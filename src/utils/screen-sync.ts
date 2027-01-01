import type {ScreenConfig} from './zmkx-types';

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

function resolveIntervalMs(intervalMs: number | undefined): number {
  if (intervalMs === undefined) return SCREEN_SYNC_INTERVAL_MS;
  return Number.isFinite(intervalMs)
    ? Math.max(0, intervalMs)
    : SCREEN_SYNC_INTERVAL_MS;
}

export function createScreenSync(options: ScreenSyncOptions): ScreenSync {
  const intervalMs = resolveIntervalMs(options.intervalMs);
  const scheduler = options.scheduler ?? defaultScheduler;
  const visibility = options.visibility ?? documentVisibility;
  let running = false;
  let syncing = false;
  let generation = 0;
  let timerHandle: unknown;
  let hasTimer = false;
  let unsubscribeVisibility: (() => void) | undefined;

  function clearTimer() {
    if (!hasTimer) return;
    hasTimer = false;
    const handle = timerHandle;
    timerHandle = undefined;
    scheduler.clearInterval(handle);
  }

  function attemptSync() {
    if (!running || syncing) return;
    if (!visibility.isVisible() || options.isBusy()) return;
    syncing = true;
    const token = generation;
    let pending: ScreenConfig | undefined | Promise<ScreenConfig | undefined>;
    try {
      pending = options.read();
    } catch (error) {
      syncing = false;
      if (token === generation) options.onError?.(error);
      return;
    }
    Promise.resolve(pending).then(
      (config) => {
        if (token !== generation) return;
        syncing = false;
        if (config !== undefined) options.onConfig?.(config);
      },
      (error) => {
        if (token !== generation) return;
        syncing = false;
        options.onError?.(error);
      },
    );
  }

  return {
    get running() {
      return running;
    },
    get syncing() {
      return syncing;
    },
    start() {
      if (running) return;
      running = true;
      generation++;
      unsubscribeVisibility = visibility.subscribe(attemptSync);
      attemptSync();
      hasTimer = true;
      timerHandle = scheduler.setInterval(attemptSync, intervalMs);
    },
    stop() {
      if (running) {
        running = false;
        generation++;
        clearTimer();
        const unsubscribe = unsubscribeVisibility;
        unsubscribeVisibility = undefined;
        unsubscribe?.();
      }
      syncing = false;
    },
    syncNow() {
      attemptSync();
    },
  };
}
