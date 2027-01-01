import {expect, test} from 'bun:test';
import {
  DYNAMIC_FAILURE_MESSAGES,
  DynamicFailure,
} from '../src/utils/dynamic-failure';
import {
  createEinkJob,
  EINK_DECODE_ERROR,
  type EinkJobSnapshot,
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
