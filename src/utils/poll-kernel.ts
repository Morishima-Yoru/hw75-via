export type PollKernelScheduler = {
  // interval mode expects a repeating timer; successor mode expects a one-shot timer.
  set(callback: () => void, delayMs: number): unknown;
  clear(handle: unknown): void;
};

export type PollKernelMode = 'interval' | 'successor';

export type PollKernelOptions<T> = {
  defaultIntervalMs: number;
  intervalMs?: number;
  mode: PollKernelMode;
  scheduler: PollKernelScheduler;
  poll: () => T | Promise<T>;
  canTick?: () => boolean;
  onResult?: (result: T) => void;
  onError?: (error: unknown) => void;
};

export type PollKernel = {
  readonly running: boolean;
  readonly inFlight: boolean;
  start(): void;
  stop(): void;
  trigger(): void;
};

export function normalizeIntervalMs(
  intervalMs: number | undefined,
  defaultIntervalMs: number,
): number {
  if (intervalMs === undefined) return defaultIntervalMs;
  return Number.isFinite(intervalMs)
    ? Math.max(0, intervalMs)
    : defaultIntervalMs;
}

export function createPollKernel<T>(options: PollKernelOptions<T>): PollKernel {
  const intervalMs = normalizeIntervalMs(
    options.intervalMs,
    options.defaultIntervalMs,
  );
  const {mode, scheduler} = options;
  let running = false;
  let inFlight = false;
  let generation = 0;
  let timerHandle: unknown;
  let hasTimer = false;

  function clearTimer() {
    if (!hasTimer) return;
    hasTimer = false;
    const handle = timerHandle;
    timerHandle = undefined;
    scheduler.clear(handle);
  }

  function scheduleSuccessor(token: number) {
    if (!running || token !== generation) return;
    clearTimer();
    hasTimer = true;
    timerHandle = scheduler.set(() => {
      hasTimer = false;
      timerHandle = undefined;
      trigger();
    }, intervalMs);
  }

  function complete(
    token: number,
    result: T | undefined,
    error: unknown,
    ok: boolean,
  ) {
    if (!running || token !== generation) return;
    inFlight = false;
    if (ok) {
      options.onResult?.(result as T);
    } else {
      options.onError?.(error);
    }
    if (mode === 'successor') scheduleSuccessor(token);
  }

  function trigger() {
    if (!running || inFlight) return;
    if (options.canTick && !options.canTick()) return;
    if (mode === 'successor') clearTimer();
    inFlight = true;
    const token = generation;
    let pending: T | Promise<T>;
    try {
      pending = options.poll();
    } catch (error) {
      if (!running || token !== generation) return;
      inFlight = false;
      options.onError?.(error);
      if (mode === 'successor') scheduleSuccessor(token);
      return;
    }
    Promise.resolve(pending).then(
      (result) => complete(token, result, undefined, true),
      (error) => complete(token, undefined, error, false),
    );
  }

  return {
    get running() {
      return running;
    },
    get inFlight() {
      return inFlight;
    },
    start() {
      if (running) return;
      running = true;
      generation++;
      if (mode === 'interval') {
        hasTimer = true;
        timerHandle = scheduler.set(() => trigger(), intervalMs);
      }
      trigger();
    },
    stop() {
      running = false;
      generation++;
      inFlight = false;
      clearTimer();
    },
    trigger,
  };
}
