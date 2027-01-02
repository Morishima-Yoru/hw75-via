import {expect, test} from 'bun:test';
import {
  DYNAMIC_FAILURE_MESSAGES,
  DynamicFailure,
} from '../src/utils/dynamic-failure';
import {
  createEinkJob,
  EINK_DECODE_ERROR,
  type EinkJobSnapshot,
  type EinkMemoryAdapter,
  type EinkMemoryScheduler,
  type EinkMemento,
  type EinkRestore,
} from '../src/utils/eink-job';
import {loadImage, monochrome} from '../src/utils/eink-image';
import {HEIGHT, WIDTH} from '../src/utils/hw75-constants';
import {deferred} from './deferred';

function solidPixels(value: number) {
  const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let index = 0; index < pixels.length; index += 4) {
    pixels[index] = value;
    pixels[index + 1] = value;
    pixels[index + 2] = value;
    pixels[index + 3] = 255;
  }
  return pixels;
}

function imageFile(name = 'cat.png') {
  return new File([new Uint8Array([1])], name, {type: 'image/png'});
}

type ScheduledTimeout = {
  handle: number;
  callback: () => void;
  delayMs: number;
  cleared: boolean;
  fired: boolean;
};

function createFakeTimeoutScheduler() {
  let nextHandle = 1;
  const timers: ScheduledTimeout[] = [];
  const scheduler: EinkMemoryScheduler = {
    setTimeout(callback, delayMs) {
      const handle = nextHandle++;
      timers.push({handle, callback, delayMs, cleared: false, fired: false});
      return handle;
    },
    clearTimeout(handle) {
      const timer = timers.find((entry) => entry.handle === handle);
      if (timer) timer.cleared = true;
    },
  };
  const active = () =>
    timers.filter((entry) => !entry.cleared && !entry.fired);
  function tick() {
    for (const timer of active()) {
      timer.fired = true;
      timer.callback();
    }
  }
  return {scheduler, timers, active, tick};
}

function createFakeMemory(initial?: EinkRestore) {
  const scheduler = createFakeTimeoutScheduler();
  const saved: EinkMemento[] = [];
  let loads = 0;
  const memory: EinkMemoryAdapter = {
    load() {
      loads++;
      return initial;
    },
    save(memento) {
      saved.push(memento);
    },
    scheduler: scheduler.scheduler,
  };
  return {
    memory,
    saved,
    scheduler,
    get loads() {
      return loads;
    },
  };
}

test('restore exposes a ready preview with stored source, options and ack', () => {
  const pixels = solidPixels(210);
  const job = createEinkJob({
    read: async () => {
      throw new Error('should not read');
    },
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
    restore: {
      source: {name: 'remembered.png', pixels},
      options: {threshold: 90, invert: true, dither: true},
      ack: 9,
    },
  });
  expect(job.getSnapshot()).toEqual({
    phase: 'ready',
    source: {name: 'remembered.png', pixels},
    options: {threshold: 90, invert: true, dither: true},
    frame: monochrome(pixels, 90, true, true),
    progress: undefined,
    ack: 9,
    error: '',
  });
});

test('restore options without a source stay idle', () => {
  const job = createEinkJob({
    read: async () => solidPixels(0),
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
    restore: {options: {threshold: 44, invert: true}},
  });
  expect(job.getSnapshot()).toMatchObject({
    phase: 'idle',
    source: undefined,
    frame: undefined,
    options: {threshold: 44, invert: true, dither: false},
    ack: undefined,
  });
});

test('read success builds the monochrome frame and notifies subscribers', async () => {
  const pixels = solidPixels(200);
  const pending = deferred<Uint8ClampedArray>();
  const job = createEinkJob({
    read: () => pending.promise,
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
  });
  const snapshots: EinkJobSnapshot[] = [];
  const unsubscribe = job.subscribe(() => snapshots.push(job.getSnapshot()));
  expect(job.getSnapshot()).toEqual({
    phase: 'idle',
    source: undefined,
    options: {threshold: 128, invert: false, dither: false},
    frame: undefined,
    progress: undefined,
    ack: undefined,
    error: '',
  });

  const choosing = job.chooseFile(imageFile('cat.png'));
  expect(job.getSnapshot().phase).toBe('reading');
  expect(job.getSnapshot().source).toBeUndefined();
  pending.resolve(pixels);
  await choosing;

  const snapshot = job.getSnapshot();
  expect(snapshot.phase).toBe('ready');
  expect(snapshot.source).toEqual({name: 'cat.png', pixels});
  expect(snapshot.frame).toEqual(monochrome(pixels, 128, false, false));
  expect(snapshot.error).toBe('');
  expect(snapshots.at(-1)).toBe(snapshot);
  unsubscribe();
});

test('initial options produce the matching preview frame', async () => {
  const pixels = solidPixels(200);
  const job = createEinkJob({
    read: async () => pixels,
    upload: async () => 0,
    beginActivity: () => () => {},
    isActive: () => true,
    initialOptions: {threshold: 100, invert: true, dither: true},
  });
  await job.chooseFile(imageFile());
  expect(job.getSnapshot().options).toEqual({
    threshold: 100,
    invert: true,
    dither: true,
  });
  expect(job.getSnapshot().frame).toEqual(monochrome(pixels, 100, true, true));
});

test('read failure preserves the local decode error and returns to idle', async () => {
  const pixels = solidPixels(200);
  let attempts = 0;
  const job = createEinkJob({
    read: async () => {
      attempts++;
      if (attempts === 1) throw new Error('Expected a PNG or JPEG image.');
      if (attempts === 2) throw new Error('Decoder rejected the image.');
      return pixels;
    },
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
  });

  await job.chooseFile(imageFile('broken.png'));
  expect(job.getSnapshot()).toMatchObject({
    phase: 'idle',
    source: undefined,
    frame: undefined,
    error: 'Expected a PNG or JPEG image.',
  });
  expect(job.getSnapshot().error).not.toBe(
    DYNAMIC_FAILURE_MESSAGES.invalidReply,
  );

  await job.chooseFile(imageFile('broken-again.png'));
  expect(job.getSnapshot()).toMatchObject({
    phase: 'idle',
    source: undefined,
    frame: undefined,
    error: 'Decoder rejected the image.',
  });

  await job.chooseFile(imageFile('cat.png'));
  expect(job.getSnapshot()).toMatchObject({
    phase: 'ready',
    error: '',
  });
  expect(job.getSnapshot().source?.name).toBe('cat.png');
});

test('read failure uses the canonical fallback for non-Error rejections', async () => {
  const job = createEinkJob({
    read: async () => {
      throw new TypeError('opaque decoder failure');
    },
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
  });

  await job.chooseFile(imageFile('broken.png'));
  expect(job.getSnapshot()).toMatchObject({
    phase: 'idle',
    error: EINK_DECODE_ERROR,
  });
});

test('loadImage rejects invalid files with the canonical local decode error', async () => {
  await expect(
    loadImage(new File(['<svg/>'], 'fake.png', {type: 'image/png'})),
  ).rejects.toThrow(EINK_DECODE_ERROR);
});

test('changing options recomputes the frame and clears ack', async () => {
  const pixels = solidPixels(200);
  const job = createEinkJob({
    read: async () => pixels,
    upload: async () => 42,
    beginActivity: () => () => {},
    isActive: () => true,
  });
  await job.chooseFile(imageFile());
  await job.upload();
  expect(job.getSnapshot().ack).toBe(42);

  job.setOptions({invert: true});
  const snapshot = job.getSnapshot();
  expect(snapshot.options).toEqual({
    threshold: 128,
    invert: true,
    dither: false,
  });
  expect(snapshot.ack).toBeUndefined();
  expect(snapshot.frame).toEqual(monochrome(pixels, 128, true, false));

  await job.upload();
  expect(job.getSnapshot().ack).toBe(42);
  job.setOptions({invert: true});
  expect(job.getSnapshot().ack).toBe(42);
});

test('choosing a replacement source clears ack before reading', async () => {
  const pixels = solidPixels(200);
  const pending = deferred<Uint8ClampedArray>();
  let reads = 0;
  const job = createEinkJob({
    read: () => {
      reads++;
      return reads === 1 ? Promise.resolve(pixels) : pending.promise;
    },
    upload: async () => 42,
    beginActivity: () => () => {},
    isActive: () => true,
  });
  await job.chooseFile(imageFile('first.png'));
  await job.upload();
  expect(job.getSnapshot()).toMatchObject({ack: 42, error: ''});

  const replacing = job.chooseFile(imageFile('second.png'));
  expect(job.getSnapshot()).toMatchObject({
    phase: 'reading',
    source: undefined,
    frame: undefined,
    ack: undefined,
    error: '',
  });
  pending.resolve(pixels);
  await replacing;
  expect(job.getSnapshot()).toMatchObject({
    phase: 'ready',
    source: {name: 'second.png'},
    ack: undefined,
    error: '',
  });
});

test('changing options keeps the previous operation error until the next operation starts', async () => {
  const pixels = solidPixels(200);
  let fail = true;
  const job = createEinkJob({
    read: async () => pixels,
    upload: async () => {
      if (fail) throw new Error('Upload broke.');
      return 5;
    },
    beginActivity: () => () => {},
    isActive: () => true,
  });
  await job.chooseFile(imageFile());
  await job.upload();
  expect(job.getSnapshot().error).toBe('Upload broke.');

  job.setOptions({threshold: 100});
  expect(job.getSnapshot().error).toBe('Upload broke.');
  expect(job.getSnapshot().frame).toEqual(
    monochrome(pixels, 100, false, false),
  );

  fail = false;
  await job.upload();
  expect(job.getSnapshot().error).toBe('');
  expect(job.getSnapshot().ack).toBe(5);
});

test('setOptions is ignored while uploading', async () => {
  const pixels = solidPixels(200);
  const pending = deferred<number>();
  const job = createEinkJob({
    read: async () => pixels,
    upload: () => pending.promise,
    beginActivity: () => () => {},
    isActive: () => true,
  });
  await job.chooseFile(imageFile());
  const frame = job.getSnapshot().frame;
  const uploading = job.upload();
  job.setOptions({threshold: 10, invert: true, dither: true});
  expect(job.getSnapshot().options).toEqual({
    threshold: 128,
    invert: false,
    dither: false,
  });
  expect(job.getSnapshot().frame).toBe(frame);
  pending.resolve(3);
  await uploading;
  expect(job.getSnapshot().ack).toBe(3);
});

test('upload reports progress while active, sets ack and releases activity', async () => {
  const pixels = solidPixels(200);
  const pending = deferred<number>();
  let report: ((percent: number) => void) | undefined;
  let uploadedBits: Uint8Array | undefined;
  let leases = 0;
  let releases = 0;
  const job = createEinkJob({
    read: async () => pixels,
    upload: (bits, onProgress) => {
      uploadedBits = bits;
      report = onProgress;
      return pending.promise;
    },
    beginActivity: () => {
      leases++;
      return () => {
        releases++;
      };
    },
    isActive: () => true,
  });
  await job.chooseFile(imageFile());
  const uploading = job.upload();
  expect(job.getSnapshot()).toMatchObject({
    phase: 'uploading',
    progress: 0,
    ack: undefined,
    error: '',
  });
  expect(leases).toBe(1);
  expect(uploadedBits).toEqual(monochrome(pixels, 128, false, false).bits);

  report?.(25);
  expect(job.getSnapshot().progress).toBe(25);
  report?.(100);
  expect(job.getSnapshot().progress).toBe(100);
  expect(job.getSnapshot().ack).toBeUndefined();

  pending.resolve(77);
  await uploading;
  expect(job.getSnapshot()).toMatchObject({
    phase: 'ready',
    progress: undefined,
    ack: 77,
    error: '',
  });
  expect(releases).toBe(1);

  report?.(50);
  expect(job.getSnapshot().progress).toBeUndefined();
  expect(job.getSnapshot().ack).toBe(77);
});

test('upload failure clears progress, exposes the error and releases activity', async () => {
  const pixels = solidPixels(200);
  const pending = deferred<number>();
  let report: ((percent: number) => void) | undefined;
  let releases = 0;
  const job = createEinkJob({
    read: async () => pixels,
    upload: (_bits, onProgress) => {
      report = onProgress;
      return pending.promise;
    },
    beginActivity: () => () => {
      releases++;
    },
    isActive: () => true,
  });
  await job.chooseFile(imageFile());
  const uploading = job.upload();
  report?.(40);
  expect(job.getSnapshot().progress).toBe(40);
  pending.reject(new Error('Upload rejected.'));
  await uploading;
  expect(job.getSnapshot()).toMatchObject({
    phase: 'ready',
    progress: undefined,
    ack: undefined,
    error: 'Upload rejected.',
  });
  expect(releases).toBe(1);
});

test('upload failure uses the canonical fallback for non-Error rejections', async () => {
  const job = createEinkJob({
    read: async () => solidPixels(200),
    upload: async () => {
      throw new TypeError('unexpected');
    },
    beginActivity: () => () => {},
    isActive: () => true,
  });
  await job.chooseFile(imageFile());
  await job.upload();
  expect(job.getSnapshot().error).toBe('Cannot upload image.');
});

test('upload failure surfaces typed DynamicFailure messages', async () => {
  const job = createEinkJob({
    read: async () => solidPixels(200),
    upload: async () => {
      throw new DynamicFailure('transferStopped');
    },
    beginActivity: () => () => {},
    isActive: () => true,
  });
  await job.chooseFile(imageFile());
  await job.upload();
  expect(job.getSnapshot().error).toBe(
    DYNAMIC_FAILURE_MESSAGES.transferStopped,
  );
});

test('choosing another file while reading is ignored', async () => {
  const pixels = solidPixels(200);
  const pending = deferred<Uint8ClampedArray>();
  let reads = 0;
  const job = createEinkJob({
    read: () => {
      reads++;
      return pending.promise;
    },
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
  });
  const first = job.chooseFile(imageFile('first.png'));
  await job.chooseFile(imageFile('second.png'));
  expect(reads).toBe(1);
  pending.resolve(pixels);
  await first;
  expect(job.getSnapshot().source?.name).toBe('first.png');
});

test('choosing a file or starting another upload while uploading is ignored', async () => {
  const pixels = solidPixels(200);
  const pending = deferred<number>();
  let reads = 0;
  let uploads = 0;
  const job = createEinkJob({
    read: async () => {
      reads++;
      return pixels;
    },
    upload: () => {
      uploads++;
      return pending.promise;
    },
    beginActivity: () => () => {},
    isActive: () => true,
  });
  await job.chooseFile(imageFile('first.png'));
  expect(reads).toBe(1);
  const uploading = job.upload();
  await job.chooseFile(imageFile('second.png'));
  await job.upload();
  expect(reads).toBe(1);
  expect(uploads).toBe(1);
  expect(job.getSnapshot().source?.name).toBe('first.png');
  expect(job.getSnapshot().phase).toBe('uploading');
  pending.resolve(8);
  await uploading;
  expect(job.getSnapshot().ack).toBe(8);
});

test('choose and upload are ignored while inactive', async () => {
  const pixels = solidPixels(200);
  let active = false;
  let reads = 0;
  let uploads = 0;
  const job = createEinkJob({
    read: async () => {
      reads++;
      return pixels;
    },
    upload: async () => {
      uploads++;
      return 1;
    },
    beginActivity: () => () => {},
    isActive: () => active,
  });
  await job.chooseFile(imageFile());
  expect(reads).toBe(0);
  expect(job.getSnapshot().phase).toBe('idle');

  active = true;
  await job.chooseFile(imageFile());
  active = false;
  await job.upload();
  expect(uploads).toBe(0);
  expect(job.getSnapshot().phase).toBe('ready');
  expect(job.getSnapshot().ack).toBeUndefined();
});

test('aborting mid-read drops the late result', async () => {
  const pixels = solidPixels(200);
  const pending = deferred<Uint8ClampedArray>();
  let active = true;
  const job = createEinkJob({
    read: () => pending.promise,
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => active,
  });
  const choosing = job.chooseFile(imageFile());
  active = false;
  pending.resolve(pixels);
  await choosing;
  expect(job.getSnapshot()).toMatchObject({
    phase: 'idle',
    source: undefined,
    frame: undefined,
    error: '',
  });
});

test('disposing mid-read drops late results and ignores later actions', async () => {
  const pending = deferred<Uint8ClampedArray>();
  let reads = 0;
  const job = createEinkJob({
    read: () => {
      reads++;
      return pending.promise;
    },
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
  });
  const choosing = job.chooseFile(imageFile());
  job.dispose();
  expect(job.getSnapshot().phase).toBe('idle');
  pending.reject(new Error('late read failure'));
  await choosing;
  expect(job.getSnapshot()).toMatchObject({
    phase: 'idle',
    source: undefined,
    frame: undefined,
    error: '',
  });
  await job.chooseFile(imageFile('ignored.png'));
  expect(reads).toBe(1);
});

test('aborting mid-upload ignores progress, drops the ack and releases activity', async () => {
  const pixels = solidPixels(200);
  const pending = deferred<number>();
  let active = true;
  let report: ((percent: number) => void) | undefined;
  let releases = 0;
  const job = createEinkJob({
    read: async () => pixels,
    upload: (_bits, onProgress) => {
      report = onProgress;
      return pending.promise;
    },
    beginActivity: () => () => {
      releases++;
    },
    isActive: () => active,
  });
  await job.chooseFile(imageFile());
  const uploading = job.upload();
  report?.(30);
  expect(job.getSnapshot().progress).toBe(30);
  active = false;
  report?.(80);
  expect(job.getSnapshot().progress).toBe(30);
  pending.resolve(99);
  await uploading;
  expect(job.getSnapshot()).toMatchObject({
    phase: 'ready',
    progress: undefined,
    ack: undefined,
    error: '',
  });
  expect(releases).toBe(1);
});

test('aborting mid-upload drops a late rejection', async () => {
  const pixels = solidPixels(200);
  const pending = deferred<number>();
  let active = true;
  let releases = 0;
  const job = createEinkJob({
    read: async () => pixels,
    upload: () => pending.promise,
    beginActivity: () => () => {
      releases++;
    },
    isActive: () => active,
  });
  await job.chooseFile(imageFile());
  const uploading = job.upload();
  active = false;
  pending.reject(new Error('late upload failure'));
  await uploading;
  expect(job.getSnapshot()).toMatchObject({
    phase: 'ready',
    progress: undefined,
    ack: undefined,
    error: '',
  });
  expect(releases).toBe(1);
});

test('memory load restores the remembered source, options and ack', () => {
  const pixels = solidPixels(210);
  const fake = createFakeMemory({
    source: {name: 'remembered.png', pixels},
    options: {threshold: 90, invert: true, dither: true},
    ack: 9,
  });
  const job = createEinkJob({
    read: async () => pixels,
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
    memory: fake.memory,
  });
  expect(fake.loads).toBe(1);
  expect(job.getSnapshot()).toEqual({
    phase: 'ready',
    source: {name: 'remembered.png', pixels},
    options: {threshold: 90, invert: true, dither: true},
    frame: monochrome(pixels, 90, true, true),
    progress: undefined,
    ack: 9,
    error: '',
  });
});

test('ready source debounces memory save through the scheduler', async () => {
  const pixels = solidPixels(200);
  const fake = createFakeMemory();
  const job = createEinkJob({
    read: async () => pixels,
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
    memory: fake.memory,
  });
  await job.chooseFile(imageFile('cat.png'));
  expect(fake.saved).toEqual([]);
  expect(fake.scheduler.active()).toHaveLength(1);
  expect(fake.scheduler.active()[0].delayMs).toBe(180);
  fake.scheduler.tick();
  expect(fake.saved).toHaveLength(1);
  expect(fake.saved[0]).toEqual({
    source: {name: 'cat.png', pixels},
    options: {threshold: 128, invert: false, dither: false},
    ack: undefined,
  });
  expect(fake.scheduler.active()).toHaveLength(0);
});

test('rapid option changes coalesce into one debounced save', async () => {
  const pixels = solidPixels(200);
  const fake = createFakeMemory();
  const job = createEinkJob({
    read: async () => pixels,
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
    memory: fake.memory,
  });
  await job.chooseFile(imageFile('cat.png'));
  job.setOptions({threshold: 90});
  job.setOptions({invert: true});
  job.setOptions({dither: true});
  expect(fake.saved).toEqual([]);
  expect(fake.scheduler.active()).toHaveLength(1);
  expect(
    fake.scheduler.timers.filter((timer) => timer.cleared),
  ).toHaveLength(3);
  fake.scheduler.tick();
  expect(fake.saved).toHaveLength(1);
  expect(fake.saved[0]).toEqual({
    source: {name: 'cat.png', pixels},
    options: {threshold: 90, invert: true, dither: true},
    ack: undefined,
  });
});

test('replacing the source cancels a pending save and persists the new file', async () => {
  const firstPixels = solidPixels(200);
  const secondPixels = solidPixels(40);
  const reads: Array<(pixels: Uint8ClampedArray) => void> = [];
  const fake = createFakeMemory();
  const job = createEinkJob({
    read: () =>
      new Promise<Uint8ClampedArray>((resolve) => {
        reads.push(resolve);
      }),
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
    memory: fake.memory,
  });
  const firstRead = job.chooseFile(imageFile('first.png'));
  reads[0](firstPixels);
  await firstRead;
  expect(fake.scheduler.active()).toHaveLength(1);

  const replacementRead = job.chooseFile(imageFile('second.png'));
  expect(fake.scheduler.active()).toHaveLength(0);
  expect(job.getSnapshot()).toMatchObject({
    phase: 'reading',
    source: undefined,
  });
  reads[1](secondPixels);
  await replacementRead;
  expect(fake.scheduler.active()).toHaveLength(1);
  fake.scheduler.tick();
  expect(fake.saved).toEqual([
    {
      source: {name: 'second.png', pixels: secondPixels},
      options: {threshold: 128, invert: false, dither: false},
      ack: undefined,
    },
  ]);
});

test('upload ack is persisted after the debounce and cleared on option edits', async () => {
  const pixels = solidPixels(200);
  const pending = deferred<number>();
  const fake = createFakeMemory();
  const job = createEinkJob({
    read: async () => pixels,
    upload: () => pending.promise,
    beginActivity: () => () => {},
    isActive: () => true,
    memory: fake.memory,
  });
  await job.chooseFile(imageFile('cat.png'));
  const uploading = job.upload();
  expect(fake.scheduler.active()).toHaveLength(0);
  expect(fake.saved).toEqual([]);
  pending.resolve(42);
  await uploading;
  expect(fake.scheduler.active()).toHaveLength(1);
  fake.scheduler.tick();
  expect(fake.saved).toEqual([
    {
      source: {name: 'cat.png', pixels},
      options: {threshold: 128, invert: false, dither: false},
      ack: 42,
    },
  ]);
  job.setOptions({invert: true});
  expect(job.getSnapshot().ack).toBeUndefined();
  expect(fake.scheduler.active()).toHaveLength(1);
  fake.scheduler.tick();
  expect(fake.saved).toHaveLength(2);
  expect(fake.saved[1]).toEqual({
    source: {name: 'cat.png', pixels},
    options: {threshold: 128, invert: true, dither: false},
    ack: undefined,
  });
});

test('dispose flushes the pending memento immediately and cancels the timer', async () => {
  const pixels = solidPixels(200);
  const fake = createFakeMemory();
  const job = createEinkJob({
    read: async () => pixels,
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
    memory: fake.memory,
  });
  await job.chooseFile(imageFile('cat.png'));
  job.setOptions({threshold: 64});
  expect(fake.saved).toEqual([]);
  expect(fake.scheduler.active()).toHaveLength(1);

  job.dispose();
  expect(fake.scheduler.active()).toHaveLength(0);
  expect(fake.saved).toEqual([
    {
      source: {name: 'cat.png', pixels},
      options: {threshold: 64, invert: false, dither: false},
      ack: undefined,
    },
  ]);

  job.dispose();
  fake.scheduler.tick();
  job.setOptions({threshold: 10});
  await job.chooseFile(imageFile('late.png'));
  await job.upload();
  expect(fake.saved).toHaveLength(1);
});

test('dispose during upload flushes the source and never saves the late ack', async () => {
  const pixels = solidPixels(200);
  const pending = deferred<number>();
  const fake = createFakeMemory();
  const job = createEinkJob({
    read: async () => pixels,
    upload: () => pending.promise,
    beginActivity: () => () => {},
    isActive: () => true,
    memory: fake.memory,
  });
  await job.chooseFile(imageFile('cat.png'));
  job.setOptions({threshold: 64});
  const uploading = job.upload();
  expect(fake.scheduler.active()).toHaveLength(0);
  expect(fake.saved).toEqual([]);

  job.dispose();
  expect(fake.scheduler.active()).toHaveLength(0);
  expect(fake.saved).toEqual([
    {
      source: {name: 'cat.png', pixels},
      options: {threshold: 64, invert: false, dither: false},
      ack: undefined,
    },
  ]);

  fake.scheduler.tick();
  pending.resolve(88);
  await uploading;
  expect(fake.saved).toHaveLength(1);
  expect(job.getSnapshot()).toMatchObject({
    phase: 'ready',
    progress: undefined,
    ack: undefined,
  });
});

test('no memory adapter keeps the job idle', () => {
  const job = createEinkJob({
    read: async () => solidPixels(0),
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
  });
  expect(job.getSnapshot()).toMatchObject({
    phase: 'idle',
    source: undefined,
    ack: undefined,
  });
});

test('memory without a source restores options and stays idle', () => {
  const fake = createFakeMemory({options: {threshold: 44, invert: true}});
  const job = createEinkJob({
    read: async () => solidPixels(0),
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
    memory: fake.memory,
  });
  expect(job.getSnapshot()).toMatchObject({
    phase: 'idle',
    source: undefined,
    frame: undefined,
    options: {threshold: 44, invert: true, dither: false},
    ack: undefined,
  });
  expect(fake.saved).toEqual([]);
  expect(fake.scheduler.active()).toHaveLength(0);
});

test('does not save while reading or idle without a source', async () => {
  const pixels = solidPixels(200);
  const pending = deferred<Uint8ClampedArray>();
  const fake = createFakeMemory();
  const job = createEinkJob({
    read: () => pending.promise,
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
    memory: fake.memory,
  });
  job.setOptions({invert: true});
  fake.scheduler.tick();
  expect(fake.scheduler.active()).toHaveLength(0);
  expect(fake.saved).toEqual([]);

  const choosing = job.chooseFile(imageFile('cat.png'));
  expect(job.getSnapshot().phase).toBe('reading');
  expect(fake.scheduler.active()).toHaveLength(0);
  fake.scheduler.tick();
  expect(fake.saved).toEqual([]);

  pending.resolve(pixels);
  await choosing;
  expect(fake.scheduler.active()).toHaveLength(1);
  fake.scheduler.tick();
  expect(fake.saved).toHaveLength(1);
  expect(fake.saved[0].options.invert).toBe(true);
});

test('explicit restore takes precedence over memory load', () => {
  const pixels = solidPixels(210);
  const rememberedPixels = solidPixels(80);
  const fake = createFakeMemory({
    source: {name: 'remembered.png', pixels: rememberedPixels},
    options: {threshold: 90, invert: false, dither: false},
    ack: 9,
  });
  const job = createEinkJob({
    read: async () => pixels,
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
    restore: {
      source: {name: 'explicit.png', pixels},
      options: {threshold: 200, invert: true, dither: false},
      ack: 3,
    },
    memory: fake.memory,
  });
  expect(fake.loads).toBe(0);
  expect(job.getSnapshot()).toMatchObject({
    phase: 'ready',
    source: {name: 'explicit.png', pixels},
    options: {threshold: 200, invert: true, dither: false},
    ack: 3,
  });
});

test('explicit restore without a source does not fall back to memory', () => {
  const rememberedPixels = solidPixels(80);
  const fake = createFakeMemory({
    source: {name: 'remembered.png', pixels: rememberedPixels},
    options: {threshold: 90, invert: false, dither: false},
    ack: 9,
  });
  const job = createEinkJob({
    read: async () => solidPixels(0),
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
    restore: {options: {threshold: 44}},
    memory: fake.memory,
  });
  expect(fake.loads).toBe(0);
  expect(job.getSnapshot()).toMatchObject({
    phase: 'idle',
    source: undefined,
    frame: undefined,
    options: {threshold: 44, invert: false, dither: false},
    ack: undefined,
  });
});

test('adapter save failures do not break the job', async () => {
  const pixels = solidPixels(200);
  const scheduler = createFakeTimeoutScheduler();
  let attempts = 0;
  const memory: EinkMemoryAdapter = {
    load: () => undefined,
    save: () => {
      attempts++;
      throw new Error('storage full');
    },
    scheduler: scheduler.scheduler,
  };
  const job = createEinkJob({
    read: async () => pixels,
    upload: async () => 5,
    beginActivity: () => () => {},
    isActive: () => true,
    memory,
  });
  await job.chooseFile(imageFile('cat.png'));
  expect(() => scheduler.tick()).not.toThrow();
  expect(attempts).toBe(1);
  expect(job.getSnapshot()).toMatchObject({phase: 'ready', error: ''});

  job.setOptions({invert: true});
  expect(() => scheduler.tick()).not.toThrow();
  expect(attempts).toBe(2);

  await job.upload();
  expect(() => scheduler.tick()).not.toThrow();
  expect(attempts).toBe(3);
  expect(job.getSnapshot()).toMatchObject({
    phase: 'ready',
    ack: 5,
    error: '',
  });

  expect(() => job.dispose()).not.toThrow();
  expect(attempts).toBe(4);
});

test('upload sends the current options to the transport', async () => {
  let sentOptions: unknown;
  const job = createEinkJob({
    read: async () => solidPixels(210),
    upload: async (_bits, _onProgress, options) => {
      sentOptions = options;
      return 7;
    },
    beginActivity: () => () => {},
    isActive: () => true,
    initialOptions: {threshold: 200, invert: true, dither: true},
  });
  await job.chooseFile(imageFile());
  await job.upload();
  expect(sentOptions).toEqual({threshold: 200, invert: true, dither: true});
});

test('readback restores a device frame while upload stays disabled without a source', async () => {
  const frame = monochrome(solidPixels(210), 90, true);
  const pending = deferred<EinkRestore | undefined>();
  let uploads = 0;
  const job = createEinkJob({
    read: async () => solidPixels(0),
    upload: async () => {
      uploads++;
      return 1;
    },
    beginActivity: () => () => {},
    isActive: () => true,
    readback: () => pending.promise,
  });
  job.hydrate();
  expect(job.getSnapshot()).toMatchObject({phase: 'idle', frame: undefined});
  pending.resolve({
    frame,
    options: {threshold: 90, invert: true, dither: false},
    ack: 7,
  });
  await pending.promise;
  await Promise.resolve();
  expect(job.getSnapshot()).toMatchObject({
    phase: 'idle',
    source: undefined,
    frame,
    options: {threshold: 90, invert: true, dither: false},
    ack: 7,
  });
  await job.upload();
  expect(uploads).toBe(0);
  expect(job.getSnapshot().ack).toBe(7);
});

test('readback is ignored after the user starts choosing a file', async () => {
  const pending = deferred<EinkRestore | undefined>();
  const pixels = deferred<Uint8ClampedArray>();
  const job = createEinkJob({
    read: () => pixels.promise,
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
    readback: () => pending.promise,
  });
  job.hydrate();
  const choosing = job.chooseFile(imageFile('local.png'));
  pending.resolve({
    source: {name: 'device.png', pixels: solidPixels(10)},
    options: {threshold: 50},
    ack: 9,
  });
  await pending.promise;
  await Promise.resolve();
  pixels.resolve(solidPixels(210));
  await choosing;
  expect(job.getSnapshot()).toMatchObject({
    phase: 'ready',
    source: {name: 'local.png'},
    options: {threshold: 128, invert: false, dither: false},
    ack: undefined,
  });
});

test('readback replaces the memory restore source when the device responds', async () => {
  const fake = createFakeMemory({
    source: {name: 'remembered.png', pixels: solidPixels(80)},
    options: {threshold: 90, invert: false, dither: false},
    ack: 9,
  });
  const pending = deferred<EinkRestore | undefined>();
  const job = createEinkJob({
    read: async () => solidPixels(0),
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
    readback: () => pending.promise,
    memory: fake.memory,
  });
  job.hydrate();
  expect(fake.loads).toBe(0);
  expect(job.getSnapshot().phase).toBe('idle');
  pending.resolve({
    frame: monochrome(solidPixels(210), 200, false),
    options: {threshold: 200, invert: false, dither: false},
    ack: 12,
  });
  await pending.promise;
  await Promise.resolve();
  expect(job.getSnapshot()).toMatchObject({
    phase: 'idle',
    ack: 12,
    options: {threshold: 200, invert: false, dither: false},
  });
});

test('explicit restore takes precedence over readback', async () => {
  let readbacks = 0;
  const job = createEinkJob({
    read: async () => solidPixels(0),
    upload: async () => 1,
    beginActivity: () => () => {},
    isActive: () => true,
    restore: {
      source: {name: 'explicit.png', pixels: solidPixels(210)},
      options: {threshold: 50, invert: true, dither: false},
      ack: 3,
    },
    readback: async () => {
      readbacks++;
      return {options: {threshold: 200}};
    },
  });
  job.hydrate();
  await Promise.resolve();
  await Promise.resolve();
  expect(readbacks).toBe(0);
  expect(job.getSnapshot()).toMatchObject({
    phase: 'ready',
    source: {name: 'explicit.png'},
    options: {threshold: 50, invert: true, dither: false},
    ack: 3,
  });
});

test('disposing mid-upload releases activity immediately and drops late results', async () => {
  const pixels = solidPixels(200);
  const pending = deferred<number>();
  let releases = 0;
  const job = createEinkJob({
    read: async () => pixels,
    upload: () => pending.promise,
    beginActivity: () => () => {
      releases++;
    },
    isActive: () => true,
  });
  await job.chooseFile(imageFile());
  const uploading = job.upload();
  expect(releases).toBe(0);
  job.dispose();
  expect(releases).toBe(1);
  expect(job.getSnapshot()).toMatchObject({
    phase: 'ready',
    progress: undefined,
    ack: undefined,
  });
  pending.resolve(123);
  await uploading;
  expect(job.getSnapshot()).toMatchObject({
    phase: 'ready',
    progress: undefined,
    ack: undefined,
    error: '',
  });
  expect(releases).toBe(1);
  await job.upload();
  expect(job.getSnapshot().ack).toBeUndefined();
});
