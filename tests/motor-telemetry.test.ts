import {expect, test} from 'bun:test';
import {
  ANGLE_CONTROL_MODE,
  angleDegrees,
  chartPoints,
  createMotorTelemetrySampler,
  currentAngleDegrees,
  currentAngleSample,
  currentVelocitySample,
  DEFAULT_TELEMETRY_HISTORY_LIMIT,
  DEFAULT_TELEMETRY_INTERVAL_MS,
  normalizeAngle,
  targetAngleDegrees,
  targetAngleSample,
  targetVelocitySample,
  velocitySample,
  type MotorTelemetryScheduler,
} from '../src/utils/motor-telemetry';
import type {MotorState} from '../src/utils/zmkx';
import {deferred} from './deferred';

function motorState(overrides: Partial<MotorState> = {}): MotorState {
  return {
    timestamp: 0,
    controlMode: 2,
    currentAngle: 0,
    currentVelocity: 0,
    targetAngle: 0,
    targetVelocity: 0,
    targetVoltage: 0,
    ...overrides,
  };
}

type ScheduledTimer = {
  handle: number;
  callback: () => void;
  delayMs: number;
  cleared: boolean;
};

function createFakeScheduler() {
  let nextHandle = 1;
  const timers: ScheduledTimer[] = [];
  const scheduler: MotorTelemetryScheduler = {
    setTimeout(callback, delayMs) {
      const handle = nextHandle++;
      timers.push({handle, callback, delayMs, cleared: false});
      return handle;
    },
    clearTimeout(handle) {
      const timer = timers.find((entry) => entry.handle === handle);
      if (timer) timer.cleared = true;
    },
  };
  const active = () => timers.filter((entry) => !entry.cleared);
  const last = () => active().at(-1);
  function runNext() {
    const timer = active()[0];
    if (!timer) throw new Error('no scheduled timer');
    timer.cleared = true;
    timer.callback();
  }
  return {scheduler, timers, active, last, runNext};
}

async function flush() {
  for (let index = 0; index < 4; index++) await Promise.resolve();
}

test('samples sequentially on the configured interval and keeps bounded history', async () => {
  const fake = createFakeScheduler();
  const first = deferred<MotorState | undefined>();
  const second = deferred<MotorState | undefined>();
  const third = deferred<MotorState | undefined>();
  const reads = [first, second, third];
  const samples: Array<{state: MotorState; history: MotorState[]}> = [];
  const updates: Array<{
    motor?: MotorState;
    history: MotorState[];
    error: unknown;
  }> = [];
  let readCount = 0;
  const sampler = createMotorTelemetrySampler({
    read: () => reads[readCount++].promise,
    intervalMs: 40,
    historyLimit: 2,
    scheduler: fake.scheduler,
    onSample: (state, history) => samples.push({state, history: [...history]}),
    onUpdate: (update) =>
      updates.push({...update, history: [...update.history]}),
  });
  sampler.start();
  sampler.start();
  expect(readCount).toBe(1);
  expect(fake.active()).toHaveLength(0);

  first.resolve(motorState({timestamp: 1}));
  await flush();

  expect(fake.active()).toHaveLength(1);
  expect(fake.last()?.delayMs).toBe(40);
  expect(sampler.history.map((state) => state.timestamp)).toEqual([1]);
  expect(sampler.motor).toEqual(motorState({timestamp: 1}));
  expect(samples).toEqual([
    {state: motorState({timestamp: 1}), history: [motorState({timestamp: 1})]},
  ]);
  expect(updates).toEqual([
    {
      motor: motorState({timestamp: 1}),
      history: [motorState({timestamp: 1})],
      error: undefined,
    },
  ]);

  expect(readCount).toBe(1);
  fake.runNext();
  expect(readCount).toBe(2);
  expect(fake.active()).toHaveLength(0);
  second.resolve(motorState({timestamp: 2}));
  await flush();

  expect(fake.active()).toHaveLength(1);
  fake.runNext();
  third.resolve(motorState({timestamp: 3}));
  await flush();

  expect(sampler.history.map((state) => state.timestamp)).toEqual([2, 3]);
  expect(samples[2].history.map((state) => state.timestamp)).toEqual([2, 3]);
  expect(updates[2].history.map((state) => state.timestamp)).toEqual([2, 3]);
  expect(sampler.motor).toEqual(motorState({timestamp: 3}));
  sampler.stop();
});

test('reports transient read failures and keeps polling until a sample recovers', async () => {
  const fake = createFakeScheduler();
  const results: Array<() => Promise<MotorState | undefined>> = [
    async () => {
      throw new Error('motor offline');
    },
    async () => motorState({timestamp: 5}),
  ];
  let reads = 0;
  const errors: unknown[] = [];
  const updates: Array<{
    motor?: MotorState;
    history: MotorState[];
    error: unknown;
  }> = [];
  const samples: MotorState[] = [];
  const sampler = createMotorTelemetrySampler({
    read: () => results[reads++](),
    intervalMs: 50,
    historyLimit: 10,
    scheduler: fake.scheduler,
    onSample: (state) => samples.push(state),
    onError: (error) => errors.push(error),
    onUpdate: (update) =>
      updates.push({...update, history: [...update.history]}),
  });
  sampler.start();
  await flush();

  expect(reads).toBe(1);
  expect(errors).toHaveLength(1);
  expect((errors[0] as Error).message).toBe('motor offline');
  expect(updates[0]).toEqual({
    motor: undefined,
    history: [],
    error: errors[0],
  });
  expect(samples).toEqual([]);
  expect(fake.active()).toHaveLength(1);

  fake.runNext();
  await flush();

  expect(reads).toBe(2);
  expect(samples).toEqual([motorState({timestamp: 5})]);
  expect(updates[1]).toEqual({
    motor: motorState({timestamp: 5}),
    history: [motorState({timestamp: 5})],
    error: undefined,
  });
  expect(fake.active()).toHaveLength(1);
  sampler.stop();
});

test('captures synchronous reader exceptions and continues past undefined samples', async () => {
  const fake = createFakeScheduler();
  let reads = 0;
  const errors: unknown[] = [];
  const samples: MotorState[] = [];
  const sampler = createMotorTelemetrySampler({
    read: () => {
      reads++;
      if (reads === 1) throw new Error('sync failure');
      if (reads === 2) return undefined;
      return motorState({timestamp: reads});
    },
    scheduler: fake.scheduler,
    onError: (error) => errors.push(error),
    onSample: (state) => samples.push(state),
  });
  sampler.start();
  expect(reads).toBe(1);
  await flush();

  expect(errors).toHaveLength(1);
  expect((errors[0] as Error).message).toBe('sync failure');
  expect(fake.active()).toHaveLength(1);

  fake.runNext();
  await flush();

  expect(reads).toBe(2);
  expect(samples).toEqual([]);
  expect(fake.active()).toHaveLength(1);

  fake.runNext();
  await flush();

  expect(reads).toBe(3);
  expect(samples).toEqual([motorState({timestamp: 3})]);
  expect(sampler.history).toEqual([motorState({timestamp: 3})]);
  sampler.stop();
});

test('uses a 50 ms cadence and 250-sample history by default', async () => {
  const fake = createFakeScheduler();
  let reads = 0;
  const sampler = createMotorTelemetrySampler({
    read: async () => motorState({timestamp: ++reads}),
    scheduler: fake.scheduler,
  });
  expect(DEFAULT_TELEMETRY_INTERVAL_MS).toBe(50);
  expect(DEFAULT_TELEMETRY_HISTORY_LIMIT).toBe(250);
  sampler.start();
  await flush();
  expect(fake.last()?.delayMs).toEqual(50);

  for (let index = 2; index <= 255; index++) {
    fake.runNext();
    await flush();
  }

  expect(reads).toBe(255);
  expect(sampler.history).toHaveLength(250);
  expect(sampler.history[0].timestamp).toBe(6);
  expect(sampler.history[249].timestamp).toBe(255);
  sampler.stop();
});

test('stop cancels pending timers and ignores a late in-flight sample', async () => {
  const fake = createFakeScheduler();
  const pending = deferred<MotorState | undefined>();
  let reads = 0;
  const samples: MotorState[] = [];
  const errors: unknown[] = [];
  const updates: unknown[] = [];
  const sampler = createMotorTelemetrySampler({
    read: () => {
      reads++;
      return pending.promise;
    },
    scheduler: fake.scheduler,
    onSample: (state) => samples.push(state),
    onError: (error) => errors.push(error),
    onUpdate: (update) => updates.push(update),
  });
  sampler.start();
  expect(reads).toBe(1);
  sampler.stop();
  expect(sampler.running).toBe(false);

  pending.resolve(motorState({timestamp: 9}));
  await flush();

  expect(samples).toEqual([]);
  expect(errors).toEqual([]);
  expect(updates).toEqual([]);
  expect(fake.active()).toHaveLength(0);
  expect(sampler.history).toEqual([]);
  expect(sampler.motor).toBeUndefined();
  expect(reads).toBe(1);
});

test('stop clears a scheduled timer before the next poll', async () => {
  const fake = createFakeScheduler();
  let reads = 0;
  const sampler = createMotorTelemetrySampler({
    read: async () => motorState({timestamp: ++reads}),
    scheduler: fake.scheduler,
  });
  sampler.start();
  await flush();

  expect(reads).toBe(1);
  expect(fake.active()).toHaveLength(1);
  const timer = fake.last()!;
  sampler.stop();
  expect(timer.cleared).toBe(true);
  expect(fake.active()).toHaveLength(0);
  sampler.stop();
  await flush();

  expect(reads).toBe(1);
  expect(sampler.history.map((state) => state.timestamp)).toEqual([1]);
});

test('ignores a late in-flight failure after stop', async () => {
  const fake = createFakeScheduler();
  const pending = deferred<MotorState | undefined>();
  const errors: unknown[] = [];
  const sampler = createMotorTelemetrySampler({
    read: () => pending.promise,
    scheduler: fake.scheduler,
    onError: (error) => errors.push(error),
  });
  sampler.start();
  sampler.stop();
  pending.reject(new Error('late failure'));
  await flush();

  expect(errors).toEqual([]);
  expect(fake.active()).toHaveLength(0);
});

test('maps chart samples to canvas points with consistent spacing', () => {
  expect(chartPoints(0, 100, 50, () => 0)).toEqual([]);
  expect(chartPoints(3, 100, 50, (index) => [0, 1, undefined][index])).toEqual([
    {x: 0, y: 25},
    {x: 50, y: 5},
    undefined,
  ]);
  expect(chartPoints(1, 100, 50, () => -1)).toEqual([{x: 100, y: 45}]);
});

test('normalizes angles and converts radians to degrees', () => {
  expect(normalizeAngle(0)).toBe(0);
  expect(normalizeAngle(Math.PI / 2)).toBeCloseTo(Math.PI / 2);
  expect(normalizeAngle(Math.PI * 2)).toBeCloseTo(0);
  expect(normalizeAngle(-Math.PI / 2)).toBeCloseTo((Math.PI * 3) / 2);
  expect(normalizeAngle(Math.PI * 2.5)).toBeCloseTo(Math.PI / 2);
  expect(angleDegrees(Math.PI)).toBeCloseTo(180);
  expect(angleDegrees(Math.PI / 2)).toBeCloseTo(90);
  expect(angleDegrees(-Math.PI / 2)).toBeCloseTo(-90);
});

test('derives chart angle samples from current and angle-mode target angles', () => {
  const state = motorState({
    controlMode: 2,
    currentAngle: Math.PI / 2,
    targetAngle: Math.PI,
  });
  expect(currentAngleSample(state)).toBeCloseTo(Math.sin(Math.PI / 2));
  expect(targetAngleSample(state)).toBeCloseTo(Math.sin(Math.PI));
  expect(
    targetAngleSample(motorState({controlMode: 0, targetAngle: Math.PI})),
  ).toBeUndefined();
  expect(
    targetAngleSample(motorState({controlMode: 1, targetAngle: Math.PI})),
  ).toBeUndefined();
});

test('derives normalized clamped velocity chart samples', () => {
  expect(velocitySample(0)).toBe(0);
  expect(velocitySample(50)).toBe(0.5);
  expect(velocitySample(-25)).toBe(-0.25);
  expect(velocitySample(250)).toBe(1);
  expect(velocitySample(-250)).toBe(-1);
  const state = motorState({currentVelocity: 120, targetVelocity: -0.5});
  expect(currentVelocitySample(state)).toBe(1);
  expect(targetVelocitySample(state)).toBe(-0.005);
});

test('formats current and target angles in degrees only when applicable', () => {
  const angleMode = motorState({
    controlMode: 2,
    currentAngle: -Math.PI / 2,
    targetAngle: Math.PI * 2 + Math.PI / 2,
  });
  expect(currentAngleDegrees(undefined)).toBeUndefined();
  expect(targetAngleDegrees(undefined)).toBeUndefined();
  expect(currentAngleDegrees(angleMode)).toBeCloseTo(270);
  expect(targetAngleDegrees(angleMode)).toBeCloseTo(90);

  const velocityMode = motorState({
    controlMode: 1,
    currentAngle: Math.PI,
    targetAngle: Math.PI,
  });
  expect(currentAngleDegrees(velocityMode)).toBeCloseTo(180);
  expect(targetAngleDegrees(velocityMode)).toBeUndefined();
  expect(ANGLE_CONTROL_MODE).toBe(2);
});
