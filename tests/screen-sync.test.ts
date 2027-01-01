import {expect, test} from 'bun:test';
import {
  SCREEN_SYNC_INTERVAL_MS,
  createScreenSync,
  type ScreenSyncScheduler,
  type ScreenSyncVisibility,
} from '../src/utils/screen-sync';
import type {ScreenConfig} from '../src/utils/zmkx-types';
import {deferred} from './deferred';

function screenConfig(overrides: Partial<ScreenConfig> = {}): ScreenConfig {
  return {
    longPressMs: 500,
    heatHalfLifeMs: 400,
    wpmWindowS: 5,
    page: 0,
    pageOrder: [0, 1, 2],
    pageDisabled: [],
    ...overrides,
  };
}

type ScheduledInterval = {
  handle: number;
  callback: () => void;
  delayMs: number;
  cleared: boolean;
};

function createFakeScheduler() {
  let nextHandle = 1;
  const timers: ScheduledInterval[] = [];
  const scheduler: ScreenSyncScheduler = {
    setInterval(callback, delayMs) {
      const handle = nextHandle++;
      timers.push({handle, callback, delayMs, cleared: false});
      return handle;
    },
    clearInterval(handle) {
      const timer = timers.find((entry) => entry.handle === handle);
      if (timer) timer.cleared = true;
    },
  };
  const active = () => timers.filter((entry) => !entry.cleared);
  function tick() {
    for (const timer of active()) timer.callback();
  }
  return {scheduler, timers, active, tick};
}

function createFakeVisibility(initial: 'visible' | 'hidden' = 'visible') {
  let state = initial;
  const listeners = new Set<() => void>();
  const visibility: ScreenSyncVisibility = {
    isVisible: () => state === 'visible',
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  function set(next: 'visible' | 'hidden') {
    state = next;
    for (const listener of [...listeners]) listener();
  }
  return {visibility, set, listeners};
}

async function flush() {
  for (let index = 0; index < 4; index++) await Promise.resolve();
}

test('syncs immediately on start and repeats on the default interval', async () => {
  const scheduler = createFakeScheduler();
  const visibility = createFakeVisibility('visible');
  const configs: ScreenConfig[] = [];
  let reads = 0;
  const sync = createScreenSync({
    read: async () => {
      reads++;
      return screenConfig({page: (reads % 3) as ScreenConfig['page']});
    },
    isBusy: () => false,
    visibility: visibility.visibility,
    scheduler: scheduler.scheduler,
    onConfig: (config) => configs.push(config),
  });

  expect(SCREEN_SYNC_INTERVAL_MS).toBe(2500);
  sync.start();
  sync.start();
  expect(reads).toBe(1);
  await flush();

  expect(configs).toEqual([screenConfig({page: 1})]);
  expect(scheduler.active()).toHaveLength(1);
  expect(scheduler.active()[0].delayMs).toBe(SCREEN_SYNC_INTERVAL_MS);

  scheduler.tick();
  expect(reads).toBe(2);
  await flush();
  expect(configs).toEqual([
    screenConfig({page: 1}),
    screenConfig({page: 2}),
  ]);

  sync.syncNow();
  expect(reads).toBe(3);
  await flush();
  expect(configs).toEqual([
    screenConfig({page: 1}),
    screenConfig({page: 2}),
    screenConfig({page: 0}),
  ]);
  sync.stop();
});

test('skips ticks while hidden and resyncs when becoming visible again', async () => {
  const scheduler = createFakeScheduler();
  const visibility = createFakeVisibility('hidden');
  const configs: ScreenConfig[] = [];
  let reads = 0;
  const sync = createScreenSync({
    read: async () => {
      reads++;
      return screenConfig();
    },
    isBusy: () => false,
    visibility: visibility.visibility,
    scheduler: scheduler.scheduler,
    onConfig: (config) => configs.push(config),
  });

  sync.start();
  expect(reads).toBe(0);
  scheduler.tick();
  expect(reads).toBe(0);

  visibility.set('visible');
  expect(reads).toBe(1);
  await flush();
  expect(configs).toEqual([screenConfig()]);

  visibility.set('hidden');
  scheduler.tick();
  expect(reads).toBe(1);

  visibility.set('visible');
  expect(reads).toBe(2);
  await flush();
  expect(configs).toHaveLength(2);
  sync.stop();
});

test('skips sync attempts while busy and resumes once idle', async () => {
  const scheduler = createFakeScheduler();
  const visibility = createFakeVisibility('visible');
  let busy = true;
  let reads = 0;
  const sync = createScreenSync({
    read: async () => {
      reads++;
      return screenConfig();
    },
    isBusy: () => busy,
    visibility: visibility.visibility,
    scheduler: scheduler.scheduler,
  });

  sync.start();
  expect(reads).toBe(0);
  scheduler.tick();
  visibility.set('visible');
  expect(reads).toBe(0);

  busy = false;
  scheduler.tick();
  expect(reads).toBe(1);
  await flush();
  sync.stop();
});

test('skips overlapping syncs until the in-flight sync completes', async () => {
  const scheduler = createFakeScheduler();
  const visibility = createFakeVisibility('visible');
  const pending = [
    deferred<ScreenConfig>(),
    deferred<ScreenConfig>(),
  ];
  const configs: ScreenConfig[] = [];
  let reads = 0;
  const sync = createScreenSync({
    read: () => {
      const next = pending[reads++];
      return next.promise;
    },
    isBusy: () => false,
    visibility: visibility.visibility,
    scheduler: scheduler.scheduler,
    onConfig: (config) => configs.push(config),
  });

  sync.start();
  expect(reads).toBe(1);
  expect(sync.syncing).toBe(true);

  scheduler.tick();
  visibility.set('visible');
  sync.syncNow();
  expect(reads).toBe(1);

  pending[0].resolve(screenConfig());
  await flush();
  expect(sync.syncing).toBe(false);
  expect(configs).toEqual([screenConfig()]);

  scheduler.tick();
  expect(reads).toBe(2);
  expect(sync.syncing).toBe(true);
  pending[1].resolve(screenConfig({page: 2}));
  await flush();
  expect(sync.syncing).toBe(false);
  expect(configs).toEqual([screenConfig(), screenConfig({page: 2})]);
  sync.stop();
});

test('stop clears the interval and ignores visibility changes', async () => {
  const scheduler = createFakeScheduler();
  const visibility = createFakeVisibility('visible');
  let reads = 0;
  const sync = createScreenSync({
    read: async () => {
      reads++;
      return screenConfig();
    },
    isBusy: () => false,
    visibility: visibility.visibility,
    scheduler: scheduler.scheduler,
  });

  sync.start();
  await flush();
  expect(reads).toBe(1);
  expect(scheduler.active()).toHaveLength(1);
  const timer = scheduler.active()[0];

  sync.stop();
  expect(sync.running).toBe(false);
  expect(timer.cleared).toBe(true);
  expect(scheduler.active()).toHaveLength(0);

  scheduler.tick();
  visibility.set('hidden');
  visibility.set('visible');
  expect(reads).toBe(1);

  sync.stop();
  expect(scheduler.active()).toHaveLength(0);
});

test('drops a late successful result after stop', async () => {
  const scheduler = createFakeScheduler();
  const visibility = createFakeVisibility('visible');
  const pending = deferred<ScreenConfig>();
  const configs: ScreenConfig[] = [];
  const errors: unknown[] = [];
  const sync = createScreenSync({
    read: () => pending.promise,
    isBusy: () => false,
    visibility: visibility.visibility,
    scheduler: scheduler.scheduler,
    onConfig: (config) => configs.push(config),
    onError: (error) => errors.push(error),
  });

  sync.start();
  expect(sync.syncing).toBe(true);
  sync.stop();
  expect(sync.syncing).toBe(false);

  pending.resolve(screenConfig());
  await flush();

  expect(configs).toEqual([]);
  expect(errors).toEqual([]);
  expect(scheduler.active()).toHaveLength(0);
});

test('drops a late failure after stop and reports active failures', async () => {
  const scheduler = createFakeScheduler();
  const visibility = createFakeVisibility('visible');
  const failures: Array<ReturnType<typeof deferred<ScreenConfig>>> = [];
  const errors: unknown[] = [];
  let reads = 0;
  const sync = createScreenSync({
    read: () => {
      reads++;
      if (reads === 1) throw new Error('sync failure');
      const pending = deferred<ScreenConfig>();
      failures.push(pending);
      return pending.promise;
    },
    isBusy: () => false,
    visibility: visibility.visibility,
    scheduler: scheduler.scheduler,
    onConfig: () => {},
    onError: (error) => errors.push(error),
  });

  sync.start();
  expect(reads).toBe(1);
  expect(errors).toHaveLength(1);
  expect((errors[0] as Error).message).toBe('sync failure');
  expect(sync.syncing).toBe(false);

  scheduler.tick();
  expect(reads).toBe(2);
  expect(sync.syncing).toBe(true);
  sync.stop();

  failures[0].reject(new Error('late failure'));
  await flush();
  expect(errors).toHaveLength(1);
  expect(sync.syncing).toBe(false);
  expect(scheduler.active()).toHaveLength(0);
});
