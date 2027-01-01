import type {ScreenConfig} from './zmkx-types';
import {createPollKernel} from './poll-kernel';

export const SCREEN_SYNC_INTERVAL_MS = 2500;

export type ScreenSyncScheduler = {
  setInterval(callback: () => void, delayMs: number): unknown;
  clearInterval(handle: unknown): void;
};

export type ScreenSyncVisibility = {
  isVisible(): boolean;
  subscribe(listener: () => void): () => void;
};

export type ScreenSyncOptions = {
  read: () => ScreenConfig | undefined | Promise<ScreenConfig | undefined>;
  isBusy: () => boolean;
  visibility?: ScreenSyncVisibility;
  onConfig?: (config: ScreenConfig) => void;
  onError?: (error: unknown) => void;
  intervalMs?: number;
  scheduler?: ScreenSyncScheduler;
};

export type ScreenSync = {
  readonly running: boolean;
  readonly syncing: boolean;
  start(): void;
  stop(): void;
  syncNow(): void;
};

const defaultScheduler: ScreenSyncScheduler = {
  setInterval: (callback, delayMs) => globalThis.setInterval(callback, delayMs),
  clearInterval: (handle) =>
    globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
};

const documentVisibility: ScreenSyncVisibility = {
  isVisible: () =>
    typeof document !== 'undefined' && document.visibilityState === 'visible',
  subscribe(listener) {
    if (typeof document === 'undefined') return () => {};
    document.addEventListener('visibilitychange', listener);
    return () => document.removeEventListener('visibilitychange', listener);
  },
};

export function createScreenSync(options: ScreenSyncOptions): ScreenSync {
  const scheduler = options.scheduler ?? defaultScheduler;
  const visibility = options.visibility ?? documentVisibility;
  let unsubscribeVisibility: (() => void) | undefined;

  const kernel = createPollKernel<ScreenConfig | undefined>({
    defaultIntervalMs: SCREEN_SYNC_INTERVAL_MS,
    intervalMs: options.intervalMs,
    mode: 'interval',
    scheduler: {
      set: (callback, delayMs) => scheduler.setInterval(callback, delayMs),
      clear: (handle) => scheduler.clearInterval(handle),
    },
    canTick: () => visibility.isVisible() && !options.isBusy(),
    poll: () => options.read(),
    onResult: (config) => {
      if (config !== undefined) options.onConfig?.(config);
    },
    onError: (error) => options.onError?.(error),
  });

  return {
    get running() {
      return kernel.running;
    },
    get syncing() {
      return kernel.inFlight;
    },
    start() {
      if (kernel.running) return;
      unsubscribeVisibility = visibility.subscribe(() => kernel.trigger());
      kernel.start();
    },
    stop() {
      kernel.stop();
      const unsubscribe = unsubscribeVisibility;
      unsubscribeVisibility = undefined;
      unsubscribe?.();
    },
    syncNow() {
      kernel.trigger();
    },
  };
}
