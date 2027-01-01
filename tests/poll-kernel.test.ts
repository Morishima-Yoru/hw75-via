import {expect, test} from 'bun:test';
import {
  createPollKernel,
  normalizeIntervalMs,
  type PollKernelScheduler,
} from '../src/utils/poll-kernel';
import {deferred} from './deferred';

type ScheduledTimer = {
  handle: number;
  callback: () => void;
  delayMs: number;
  cleared: boolean;
};

function createFakeScheduler() {
  let nextHandle = 1;
  const timers: ScheduledTimer[] = [];
  const scheduler: PollKernelScheduler = {
    set(callback, delayMs) {
      const handle = nextHandle++;
      timers.push({handle, callback, delayMs, cleared: false});
      return handle;
    },
    clear(handle) {
      const timer = timers.find((entry) => entry.handle === handle);
      if (timer) timer.cleared = true;
    },
  };
  const active = () => timers.filter((entry) => !entry.cleared);
  function tick() {
    for (const timer of [...active()]) timer.callback();
  }
  function runNext() {
    const timer = active()[0];
    if (!timer) throw new Error('no scheduled timer');
    timer.cleared = true;
    timer.callback();
  }
  return {scheduler, timers, active, tick, runNext};
}

async function flush() {
  for (let index = 0; index < 4; index++) await Promise.resolve();
}

test('normalizes intervals against the caller default', () => {
  expect(normalizeIntervalMs(undefined, 2500)).toBe(2500);
  expect(normalizeIntervalMs(0, 2500)).toBe(0);
  expect(normalizeIntervalMs(-25, 2500)).toBe(0);
  expect(normalizeIntervalMs(Number.NaN, 2500)).toBe(2500);
  expect(normalizeIntervalMs(Number.POSITIVE_INFINITY, 2500)).toBe(2500);
  expect(normalizeIntervalMs(Number.NEGATIVE_INFINITY, 2500)).toBe(2500);
  expect(normalizeIntervalMs(40, 2500)).toBe(40);
});

test('arms timers with the normalized interval and caller default', () => {
  const cases: Array<[number | undefined, number]> = [
    [undefined, 2500],
    [0, 0],
    [-10, 0],
    [Number.NaN, 2500],
    [Number.POSITIVE_INFINITY, 2500],
    [40, 40],
  ];
  for (const [intervalMs, expectedDelay] of cases) {
    const fake = createFakeScheduler();
    const kernel = createPollKernel({
      defaultIntervalMs: 2500,
      intervalMs,
      mode: 'interval',
      scheduler: fake.scheduler,
      poll: () => undefined,
    });
    kernel.start();
    expect(fake.active()).toHaveLength(1);
    expect(fake.active()[0].delayMs).toBe(expectedDelay);
    kernel.stop();
  }
});

test('does not overlap a tick that is still in flight', async () => {
  const fake = createFakeScheduler();
  const pending = deferred<string>();
  const results: string[] = [];
  let polls = 0;
  const kernel = createPollKernel({
    mode: 'interval',
    defaultIntervalMs: 100,
    scheduler: fake.scheduler,
    poll: () => {
      polls++;
      return pending.promise;
    },
    onResult: (result) => results.push(result),
  });

  kernel.start();
  expect(polls).toBe(1);
  expect(kernel.inFlight).toBe(true);

  fake.tick();
  kernel.trigger();
  expect(polls).toBe(1);

  pending.resolve('first');
  await flush();
  expect(kernel.inFlight).toBe(false);
  expect(results).toEqual(['first']);

  fake.tick();
  expect(polls).toBe(2);
  kernel.stop();
});

test('skips interval ticks while the gate is closed and resumes when it opens', async () => {
  const fake = createFakeScheduler();
  let allowed = false;
  let polls = 0;
  const kernel = createPollKernel({
    mode: 'interval',
    defaultIntervalMs: 100,
    scheduler: fake.scheduler,
    canTick: () => allowed,
    poll: async () => {
      polls++;
    },
  });

  kernel.start();
  await flush();
  expect(polls).toBe(0);

  fake.tick();
  kernel.trigger();
  expect(polls).toBe(0);

  allowed = true;
  fake.tick();
  expect(polls).toBe(1);
  await flush();
  kernel.stop();
});

test('sequential mode awaits each tick before scheduling the next', async () => {
  const fake = createFakeScheduler();
  const pending = [deferred<string>(), deferred<string>()];
  const results: string[] = [];
  let polls = 0;
  const kernel = createPollKernel({
    mode: 'successor',
    defaultIntervalMs: 100,
    intervalMs: 30,
    scheduler: fake.scheduler,
    poll: () => pending[polls++].promise,
    onResult: (result) => results.push(result),
  });

  kernel.start();
  expect(polls).toBe(1);
  expect(fake.active()).toHaveLength(0);

  pending[0].resolve('one');
  await flush();
  expect(results).toEqual(['one']);
  expect(fake.active()).toHaveLength(1);
  expect(fake.active()[0].delayMs).toBe(30);

  fake.runNext();
  expect(polls).toBe(2);
  expect(fake.active()).toHaveLength(0);

  pending[1].resolve('two');
  await flush();
  expect(results).toEqual(['one', 'two']);
  expect(fake.active()).toHaveLength(1);
  kernel.stop();
  expect(fake.active()).toHaveLength(0);
});

test('sequential mode reports errors and still schedules the next tick', async () => {
  const fake = createFakeScheduler();
  const errors: unknown[] = [];
  let polls = 0;
  const kernel = createPollKernel({
    mode: 'successor',
    defaultIntervalMs: 100,
    intervalMs: 25,
    scheduler: fake.scheduler,
    poll: async () => {
      polls++;
      if (polls === 1) throw new Error('offline');
      return 'ok';
    },
    onError: (error) => errors.push(error),
  });

  kernel.start();
  await flush();
  expect(polls).toBe(1);
  expect((errors[0] as Error).message).toBe('offline');
  expect(fake.active()).toHaveLength(1);

  fake.runNext();
  await flush();
  expect(polls).toBe(2);
  expect(fake.active()).toHaveLength(1);
  kernel.stop();
});

test('stop cancels the timer and ignores a late resolution', async () => {
  const fake = createFakeScheduler();
  const pending = deferred<string>();
  const results: string[] = [];
  const kernel = createPollKernel({
    mode: 'interval',
    defaultIntervalMs: 100,
    scheduler: fake.scheduler,
    poll: () => pending.promise,
    onResult: (result) => results.push(result),
  });

  kernel.start();
  expect(fake.active()).toHaveLength(1);
  expect(fake.timers[0].cleared).toBe(false);

  kernel.stop();
  expect(kernel.running).toBe(false);
  expect(kernel.inFlight).toBe(false);
  expect(fake.active()).toHaveLength(0);
  expect(fake.timers[0].cleared).toBe(true);

  pending.resolve('late');
  await flush();
  expect(results).toEqual([]);
  expect(kernel.inFlight).toBe(false);
});

test('stop ignores a late rejection', async () => {
  const fake = createFakeScheduler();
  const pending = deferred<string>();
  const errors: unknown[] = [];
  const kernel = createPollKernel({
    mode: 'interval',
    defaultIntervalMs: 100,
    scheduler: fake.scheduler,
    poll: () => pending.promise,
    onError: (error) => errors.push(error),
  });

  kernel.start();
  kernel.stop();
  pending.reject(new Error('late'));
  await flush();

  expect(errors).toEqual([]);
  expect(fake.active()).toHaveLength(0);
});

test('restart bumps the generation and ignores late work from the previous run', async () => {
  const fake = createFakeScheduler();
  const first = deferred<string>();
  const second = deferred<string>();
  const pending = [first, second];
  const results: string[] = [];
  let polls = 0;
  const kernel = createPollKernel({
    mode: 'successor',
    defaultIntervalMs: 100,
    scheduler: fake.scheduler,
    poll: () => pending[polls++].promise,
    onResult: (result) => results.push(result),
  });

  kernel.start();
  expect(polls).toBe(1);
  kernel.stop();
  kernel.start();
  expect(polls).toBe(2);
  expect(fake.active()).toHaveLength(0);

  first.resolve('stale');
  await flush();
  expect(results).toEqual([]);
  expect(fake.active()).toHaveLength(0);

  second.resolve('fresh');
  await flush();
  expect(results).toEqual(['fresh']);
  expect(fake.active()).toHaveLength(1);
  kernel.stop();
});

test('restart ignores a late rejection from the previous run', async () => {
  const fake = createFakeScheduler();
  const first = deferred<string>();
  const second = deferred<string>();
  const pending = [first, second];
  const errors: unknown[] = [];
  const results: string[] = [];
  let polls = 0;
  const kernel = createPollKernel({
    mode: 'interval',
    defaultIntervalMs: 100,
    scheduler: fake.scheduler,
    poll: () => pending[polls++].promise,
    onResult: (result) => results.push(result),
    onError: (error) => errors.push(error),
  });

  kernel.start();
  kernel.stop();
  kernel.start();
  first.reject(new Error('stale failure'));
  await flush();
  expect(errors).toEqual([]);
  expect(results).toEqual([]);

  second.resolve('fresh');
  await flush();
  expect(results).toEqual(['fresh']);
  kernel.stop();
});

test('keeps a single timer handle across repeated starts and ticks', async () => {
  const fake = createFakeScheduler();
  const pending = deferred<void>();
  let polls = 0;
  const kernel = createPollKernel({
    mode: 'interval',
    defaultIntervalMs: 100,
    scheduler: fake.scheduler,
    poll: () => {
      polls++;
      return pending.promise;
    },
  });

  kernel.start();
  kernel.start();
  kernel.trigger();
  fake.tick();
  expect(polls).toBe(1);
  expect(fake.timers).toHaveLength(1);
  expect(fake.active()).toHaveLength(1);

  pending.resolve();
  await flush();
  kernel.trigger();
  await flush();
  expect(polls).toBe(2);
  expect(fake.timers).toHaveLength(1);
  expect(fake.active()).toHaveLength(1);

  kernel.stop();
  expect(fake.active()).toHaveLength(0);
});

test('sequential mode never arms duplicate successor timers', async () => {
  const fake = createFakeScheduler();
  let polls = 0;
  const kernel = createPollKernel({
    mode: 'successor',
    defaultIntervalMs: 100,
    intervalMs: 10,
    scheduler: fake.scheduler,
    poll: async () => ++polls,
  });

  kernel.start();
  kernel.start();
  await flush();
  expect(polls).toBe(1);
  expect(fake.active()).toHaveLength(1);

  fake.runNext();
  await flush();
  expect(polls).toBe(2);
  expect(fake.active()).toHaveLength(1);
  expect(fake.timers).toHaveLength(2);
  expect(fake.timers[0].cleared).toBe(true);
  expect(fake.timers[1].cleared).toBe(false);

  kernel.stop();
  expect(fake.active()).toHaveLength(0);
  expect(fake.timers[1].cleared).toBe(true);
});
