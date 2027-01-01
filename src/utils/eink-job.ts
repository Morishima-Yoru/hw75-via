import {dynamicFailureMessage} from './dynamic-failure';
import {EINK_DECODE_ERROR, monochrome} from './eink-image';

export {EINK_DECODE_ERROR};
export const EINK_UPLOAD_ERROR = 'Cannot upload image.';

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
  readonly options?: Partial<EinkOptions>;
  readonly ack?: number;
};

export type EinkJobOptions = {
  read: (file: File) => Promise<Uint8ClampedArray>;
  upload: (
    bits: Uint8Array,
    onProgress: (percent: number) => void,
  ) => Promise<number>;
  beginActivity: () => () => void;
  isActive: () => boolean;
  initialOptions?: Partial<EinkOptions>;
  restore?: EinkRestore;
};

export type EinkJob = {
  getSnapshot(): EinkJobSnapshot;
  subscribe(listener: () => void): () => void;
  chooseFile(file: File): Promise<void>;
  setOptions(patch: Partial<EinkOptions>): void;
  upload(): Promise<void>;
  dispose(): void;
};

export function createEinkJob(options: EinkJobOptions): EinkJob {
  const listeners = new Set<() => void>();
  let disposed = false;
  let readToken = 0;
  let uploadToken = 0;
  let releaseLease: (() => void) | undefined;
  const restoredOptions: EinkOptions = {
    ...EINK_DEFAULT_OPTIONS,
    ...options.initialOptions,
    ...options.restore?.options,
  };
  let restoredSource: EinkSource | undefined;
  let restoredFrame: EinkFrame | undefined;
  if (options.restore?.source) {
    try {
      restoredFrame = monochrome(
        options.restore.source.pixels,
        restoredOptions.threshold,
        restoredOptions.invert,
        restoredOptions.dither,
      );
      restoredSource = options.restore.source;
    } catch {
      restoredSource = undefined;
      restoredFrame = undefined;
    }
  }
  let snapshot: EinkJobSnapshot = {
    phase: restoredSource ? 'ready' : 'idle',
    source: restoredSource,
    options: restoredOptions,
    frame: restoredFrame,
    progress: undefined,
    ack: restoredSource ? options.restore?.ack : undefined,
    error: '',
  };

  function update(patch: Partial<EinkJobSnapshot>) {
    const next = {...snapshot, ...patch};
    if (
      next.phase === snapshot.phase &&
      next.source === snapshot.source &&
      next.options === snapshot.options &&
      next.frame === snapshot.frame &&
      next.progress === snapshot.progress &&
      next.ack === snapshot.ack &&
      next.error === snapshot.error
    ) {
      return;
    }
    snapshot = next;
    for (const listener of [...listeners]) listener();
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
      const id = await options.upload(frame.bits, (percent) => {
        if (disposed || token !== uploadToken || !options.isActive()) return;
        if (snapshot.phase !== 'uploading') return;
        update({progress: percent});
      });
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

  function dispose() {
    if (disposed) return;
    disposed = true;
    readToken++;
    uploadToken++;
    releaseActivity();
    if (snapshot.phase === 'reading') {
      update({phase: 'idle'});
    } else if (snapshot.phase === 'uploading') {
      update({phase: 'ready', progress: undefined});
    }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    chooseFile,
    setOptions,
    upload,
    dispose,
  };
}
