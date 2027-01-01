import type {MotorState} from './zmkx';

export const DEFAULT_TELEMETRY_INTERVAL_MS = 50;
export const DEFAULT_TELEMETRY_HISTORY_LIMIT = 250;
export const ANGLE_CONTROL_MODE = 2;

export type ChartPoint = {
  readonly x: number;
  readonly y: number;
};

export function chartPoints(
  count: number,
  width: number,
  height: number,
  value: (index: number) => number | undefined,
): Array<ChartPoint | undefined> {
  const points: Array<ChartPoint | undefined> = [];
  const middle = height / 2;
  for (let index = 0; index < count; index++) {
    const sample = value(index);
    if (sample === undefined) {
      points.push(undefined);
      continue;
    }
    const x = count <= 1 ? width : (index / (count - 1)) * width;
    points.push({x, y: middle - sample * height * 0.4});
  }
  return points;
}

export type MotorTelemetryScheduler = {
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
};

export type MotorTelemetryUpdate = {
  readonly motor: MotorState | undefined;
  readonly history: readonly MotorState[];
  readonly error: unknown;
};

export type MotorTelemetrySamplerOptions = {
  read: () => MotorState | undefined | Promise<MotorState | undefined>;
  intervalMs?: number;
  historyLimit?: number;
  scheduler?: MotorTelemetryScheduler;
  onSample?: (sample: MotorState, history: readonly MotorState[]) => void;
  onUpdate?: (update: MotorTelemetryUpdate) => void;
  onError?: (error: unknown) => void;
};

export type MotorTelemetrySampler = {
  readonly motor: MotorState | undefined;
  readonly history: readonly MotorState[];
  readonly running: boolean;
  start(): void;
  stop(): void;
};

const defaultScheduler: MotorTelemetryScheduler = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) =>
    globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

function resolveIntervalMs(intervalMs: number | undefined): number {
  if (intervalMs === undefined) return DEFAULT_TELEMETRY_INTERVAL_MS;
  return Number.isFinite(intervalMs)
    ? Math.max(0, intervalMs)
    : DEFAULT_TELEMETRY_INTERVAL_MS;
}

function resolveHistoryLimit(historyLimit: number | undefined): number {
  if (historyLimit === undefined) return DEFAULT_TELEMETRY_HISTORY_LIMIT;
  return Number.isFinite(historyLimit)
    ? Math.max(0, Math.floor(historyLimit))
    : DEFAULT_TELEMETRY_HISTORY_LIMIT;
}

export function normalizeAngle(rad: number): number {
  const full = Math.PI * 2;
  const normalized = rad % full;
  return normalized >= 0 ? normalized : normalized + full;
}

export function angleDegrees(rad: number): number {
  return (360 * rad) / (Math.PI * 2);
}

export function currentAngleDegrees(
  state: MotorState | undefined,
): number | undefined {
  return state === undefined
    ? undefined
    : angleDegrees(normalizeAngle(state.currentAngle));
}

export function targetAngleDegrees(
  state: MotorState | undefined,
): number | undefined {
  return state?.controlMode === ANGLE_CONTROL_MODE
    ? angleDegrees(normalizeAngle(state.targetAngle))
    : undefined;
}

export function currentAngleSample(state: MotorState): number {
  return Math.sin(state.currentAngle);
}

export function targetAngleSample(state: MotorState): number | undefined {
  return state.controlMode === ANGLE_CONTROL_MODE
    ? Math.sin(state.targetAngle)
    : undefined;
}

export function velocitySample(velocity: number): number {
  return Math.max(-100, Math.min(100, velocity)) / 100;
}

export function currentVelocitySample(state: MotorState): number {
  return velocitySample(state.currentVelocity);
}

export function targetVelocitySample(state: MotorState): number {
  return velocitySample(state.targetVelocity);
}

export function createMotorTelemetrySampler(
  options: MotorTelemetrySamplerOptions,
): MotorTelemetrySampler {
  const intervalMs = resolveIntervalMs(options.intervalMs);
  const historyLimit = resolveHistoryLimit(options.historyLimit);
  const scheduler = options.scheduler ?? defaultScheduler;
  let motor: MotorState | undefined;
  let history: MotorState[] = [];
  let running = false;
  let generation = 0;
  let timerHandle: unknown;
  let hasTimer = false;

  function clearTimer() {
    if (!hasTimer) return;
    hasTimer = false;
    const handle = timerHandle;
    timerHandle = undefined;
    scheduler.clearTimeout(handle);
  }

  function scheduleNext() {
    if (!running) return;
    hasTimer = true;
    timerHandle = scheduler.setTimeout(() => {
      hasTimer = false;
      timerHandle = undefined;
      if (running) void poll();
    }, intervalMs);
  }

  async function poll() {
    if (!running) return;
    const token = generation;
    let sample: MotorState | undefined;
    try {
      sample = await options.read();
    } catch (error) {
      if (!running || token !== generation) return;
      options.onError?.(error);
      options.onUpdate?.({motor, history, error});
      scheduleNext();
      return;
    }
    if (!running || token !== generation) return;
    if (sample !== undefined) {
      motor = sample;
      const next = [...history, sample];
      history =
        next.length > historyLimit
          ? next.slice(next.length - historyLimit)
          : next;
      options.onSample?.(sample, history);
      options.onUpdate?.({motor, history, error: undefined});
    }
    scheduleNext();
  }

  return {
    get motor() {
      return motor;
    },
    get history() {
      return history;
    },
    get running() {
      return running;
    },
    start() {
      if (running) return;
      running = true;
      generation++;
      void poll();
    },
    stop() {
      running = false;
      generation++;
      clearTimer();
    },
  };
}
