import {dynamicFailureMessage} from './dynamic-failure';
import {EINK_DECODE_ERROR, monochrome} from './eink-image';
import {FRAME_BYTES, HEIGHT, WIDTH} from './hw75-constants';

export {EINK_DECODE_ERROR};
export const EINK_UPLOAD_ERROR = 'Cannot upload image.';
const EINK_MEMORY_SAVE_DELAY_MS = 180;

export const EINK_DEFAULT_OPTIONS: EinkOptions = {
  threshold: 128,
  invert: false,
  dither: false,
};

export type EinkOptions = {
  readonly threshold: number;
  readonly invert: boolean;
  readonly dither: boolean;
};

export type EinkSource = {
  readonly name: string;
  readonly pixels: Uint8ClampedArray;
};

export type EinkFrame = {
  readonly pixels: Uint8ClampedArray;
  readonly bits: Uint8Array;
};

export type EinkPhase = 'idle' | 'reading' | 'ready' | 'uploading';

export type EinkJobSnapshot = {
  readonly phase: EinkPhase;
  readonly source: EinkSource | undefined;
  readonly options: EinkOptions;
  readonly frame: EinkFrame | undefined;
  readonly progress: number | undefined;
  readonly ack: number | undefined;
  readonly error: string;
};

export type EinkRestore = {
  readonly source?: EinkSource;
  readonly frame?: EinkFrame;
  readonly options?: Partial<EinkOptions>;
  readonly ack?: number;
};

export type EinkMemento = {
  readonly source: EinkSource;
  readonly options: EinkOptions;
  readonly ack?: number;
};

export type EinkMemoryScheduler = {
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
};

export type EinkMemoryAdapter = {
  load(): EinkRestore | undefined;
  save(memento: EinkMemento): void;
  scheduler?: EinkMemoryScheduler;
};

export type EinkJobOptions = {
  read: (file: File) => Promise<Uint8ClampedArray>;
  upload: (
    bits: Uint8Array,
    onProgress: (percent: number) => void,
    options: EinkOptions,
  ) => Promise<number>;
  beginActivity: () => () => void;
  isActive: () => boolean;
  initialOptions?: Partial<EinkOptions>;
  // Explicit restore takes precedence over memory.load() and readback.
  restore?: EinkRestore;
  // Device readback resolves after creation and replaces memory restore.
  readback?: () => Promise<EinkRestore | undefined>;
  memory?: EinkMemoryAdapter;
};

export type EinkJob = {
  getSnapshot(): EinkJobSnapshot;
  subscribe(listener: () => void): () => void;
  hydrate(): void;
  chooseFile(file: File): Promise<void>;
  setOptions(patch: Partial<EinkOptions>): void;
  upload(): Promise<void>;
  dispose(): void;
};

const defaultMemoryScheduler: EinkMemoryScheduler = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) =>
    globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function createEinkJob(options: EinkJobOptions): EinkJob {
  const listeners = new Set<() => void>();
  const memory = options.memory;
  const memoryScheduler = memory?.scheduler ?? defaultMemoryScheduler;
  let disposed = false;
  let readToken = 0;
  let uploadToken = 0;
  let interaction = 0;
  let hydrateStarted = false;
  let releaseLease: (() => void) | undefined;
  let saveTimer: {handle: unknown} | undefined;

  function validFrame(frame: EinkFrame | undefined): frame is EinkFrame {
    return (
      frame !== undefined &&
      frame.pixels.length === WIDTH * HEIGHT * 4 &&
      frame.bits.length === FRAME_BYTES
    );
  }

  function buildSnapshot(restore: EinkRestore | undefined): EinkJobSnapshot {
    const restoredOptions: EinkOptions = {
      ...EINK_DEFAULT_OPTIONS,
      ...options.initialOptions,
      ...restore?.options,
    };
    let restoredSource: EinkSource | undefined;
    let restoredFrame: EinkFrame | undefined;
    if (restore?.source) {
      try {
        restoredFrame = monochrome(
          restore.source.pixels,
          restoredOptions.threshold,
          restoredOptions.invert,
          restoredOptions.dither,
        );
        restoredSource = restore.source;
      } catch {
        restoredSource = undefined;
        restoredFrame = undefined;
      }
    }
    if (!restoredFrame && validFrame(restore?.frame)) {
      restoredFrame = restore.frame;
    }
    const hasImage = restoredSource !== undefined || restoredFrame !== undefined;
    return {
      phase: restoredSource ? 'ready' : 'idle',
      source: restoredSource,
      options: restoredOptions,
      frame: restoredFrame,
      progress: undefined,
      ack: hasImage ? restore?.ack : undefined,
      error: '',
    };
  }

  function sameOptions(a: EinkOptions, b: EinkOptions) {
    return (
      a.threshold === b.threshold &&
      a.invert === b.invert &&
      a.dither === b.dither
    );
  }

  function sameSnapshot(a: EinkJobSnapshot, b: EinkJobSnapshot) {
    return (
      a.phase === b.phase &&
      a.source === b.source &&
      (a.options === b.options || sameOptions(a.options, b.options)) &&
      a.frame === b.frame &&
      a.progress === b.progress &&
      a.ack === b.ack &&
      a.error === b.error
    );
  }

  const restore =
    options.restore ?? (options.readback ? undefined : options.memory?.load());
  let snapshot = buildSnapshot(restore);

  function update(patch: Partial<EinkJobSnapshot>) {
    const next = {...snapshot, ...patch};
    if (sameSnapshot(snapshot, next)) return;
    const previous = snapshot;
    snapshot = next;
    syncPersistence(previous);
    for (const listener of [...listeners]) listener();
  }

  function saveMemento(
    source: EinkSource,
    memoryOptions: EinkOptions,
    ack: number | undefined,
  ) {
    if (!memory) return;
    try {
      memory.save({source, options: memoryOptions, ack});
    } catch {
      // Persistence failures must not break the job.
    }
  }

  function cancelSave() {
    if (!saveTimer) return;
    const {handle} = saveTimer;
    saveTimer = undefined;
    memoryScheduler.clearTimeout(handle);
  }

  function scheduleSave() {
    if (!memory || disposed) return;
    cancelSave();
    if (snapshot.phase !== 'ready' || !snapshot.source) return;
    const timer: {handle: unknown} = {handle: undefined};
    saveTimer = timer;
    timer.handle = memoryScheduler.setTimeout(() => {
      if (disposed || saveTimer !== timer) return;
      saveTimer = undefined;
      const {phase, source, options: currentOptions, ack} = snapshot;
      if (phase !== 'ready' || !source) return;
      saveMemento(source, currentOptions, ack);
    }, EINK_MEMORY_SAVE_DELAY_MS);
  }

  function syncPersistence(previous: EinkJobSnapshot) {
    if (!memory || disposed) return;
    if (
      previous.phase === snapshot.phase &&
      previous.source === snapshot.source &&
      previous.options === snapshot.options &&
      previous.ack === snapshot.ack
    ) {
      return;
    }
    if (snapshot.phase === 'ready' && snapshot.source) {
      scheduleSave();
    } else {
      cancelSave();
    }
  }

  function releaseActivity() {
    const release = releaseLease;
    releaseLease = undefined;
    release?.();
  }

  async function chooseFile(file: File) {
    if (
      disposed ||
      !options.isActive() ||
      snapshot.phase === 'reading' ||
      snapshot.phase === 'uploading'
    ) {
      return;
    }
    interaction++;
    const token = ++readToken;
    update({
      phase: 'reading',
      source: undefined,
      frame: undefined,
      progress: undefined,
      ack: undefined,
      error: '',
    });
    try {
      const pixels = await options.read(file);
      if (disposed || token !== readToken) return;
      if (!options.isActive()) {
        update({phase: 'idle'});
        return;
      }
      const {threshold, invert, dither} = snapshot.options;
      update({
        phase: 'ready',
        source: {name: file.name, pixels},
        frame: monochrome(pixels, threshold, invert, dither),
      });
    } catch (error) {
      if (disposed || token !== readToken) return;
      if (!options.isActive()) {
        update({phase: 'idle'});
        return;
      }
      update({
        phase: 'idle',
        error: dynamicFailureMessage(error, EINK_DECODE_ERROR),
      });
    }
  }

  function setOptions(patch: Partial<EinkOptions>) {
    if (disposed || snapshot.phase === 'uploading') return;
    const current = snapshot.options;
    const next: EinkOptions = {
      threshold: patch.threshold ?? current.threshold,
      invert: patch.invert ?? current.invert,
      dither: patch.dither ?? current.dither,
    };
    if (
      next.threshold === current.threshold &&
      next.invert === current.invert &&
      next.dither === current.dither
    ) {
      return;
    }
    interaction++;
    const frame = snapshot.source
      ? monochrome(
          snapshot.source.pixels,
          next.threshold,
          next.invert,
          next.dither,
        )
      : undefined;
    update({options: next, frame, ack: undefined});
  }

  async function upload() {
    const frame = snapshot.frame;
    if (
      disposed ||
      !options.isActive() ||
      snapshot.phase !== 'ready' ||
      !frame
    ) {
      return;
    }
    interaction++;
    const token = ++uploadToken;
    const lease = options.beginActivity();
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      lease();
    };
    releaseLease = release;
    update({
      phase: 'uploading',
      progress: 0,
      ack: undefined,
      error: '',
    });
    try {
      const id = await options.upload(
        frame.bits,
        (percent) => {
          if (disposed || token !== uploadToken || !options.isActive()) return;
          if (snapshot.phase !== 'uploading') return;
          update({progress: percent});
        },
        snapshot.options,
      );
      if (disposed || token !== uploadToken) return;
      if (!options.isActive()) {
        update({phase: 'ready', progress: undefined});
        return;
      }
      update({phase: 'ready', progress: undefined, ack: id});
    } catch (error) {
      if (disposed || token !== uploadToken) return;
      if (!options.isActive()) {
        update({phase: 'ready', progress: undefined});
        return;
      }
      update({
        phase: 'ready',
        progress: undefined,
        error: dynamicFailureMessage(error, EINK_UPLOAD_ERROR),
      });
    } finally {
      if (releaseLease === release) releaseLease = undefined;
      release();
    }
  }

  function hydrate() {
    if (
      !options.readback ||
      options.restore !== undefined ||
      hydrateStarted ||
      disposed
    ) {
      return;
    }
    hydrateStarted = true;
    if (interaction !== 0) return;
    const startedAt = interaction;
    void (async () => {
      let restoreResult: EinkRestore | undefined;
      try {
        restoreResult = await options.readback!();
      } catch {
        return;
      }
      if (disposed || interaction !== startedAt) return;
      const next = buildSnapshot(restoreResult);
      if (sameSnapshot(snapshot, next)) return;
      snapshot = next;
      for (const listener of [...listeners]) listener();
    })();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelSave();
    readToken++;
    uploadToken++;
    releaseActivity();
    if (snapshot.phase === 'reading') {
      update({phase: 'idle'});
    } else if (snapshot.phase === 'uploading') {
      update({phase: 'ready', progress: undefined});
    }
    const {source, options: currentOptions, ack} = snapshot;
    if (source) saveMemento(source, currentOptions, ack);
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    hydrate,
    chooseFile,
    setOptions,
    upload,
    dispose,
  };
}
