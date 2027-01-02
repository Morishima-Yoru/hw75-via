import {expect, test} from 'bun:test';
import {
  createDynamicResourceHost,
  type CreateDynamicResourceHostOptions,
  type DynamicResourceHost,
} from '../src/utils/dynamic-resource-host';
import type {
  ScreenSyncScheduler,
  ScreenSyncVisibility,
} from '../src/utils/screen-sync';
import type {
  DynamicDriver,
  DynamicFeature,
  KnobConfig,
  KnobLayout,
  KnobPref,
  KnobPrefUpdate,
  RgbCommand,
  RgbIndicator,
  RgbState,
  ScreenConfig,
  ScreenConfigUpdate,
} from '../src/utils/zmkx';
import {deferred} from './deferred';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function screenConfig(overrides: Partial<ScreenConfig> = {}): ScreenConfig {
  return {
    longPressMs: 500,
    heatHalfLifeMs: 1000,
    wpmWindowS: 5,
    page: 0,
    pageOrder: [0, 1, 2],
    pageDisabled: [],
    ...overrides,
  };
}

function knobConfig(overrides: Partial<KnobConfig> = {}): KnobConfig {
  return {
    demo: false,
    mode: 2,
    prefs: [{layerId: 0, active: true, mode: 2, ppr: 24}],
    ...overrides,
  };
}

function rgbState(overrides: Partial<RgbState> = {}): RgbState {
  return {
    on: true,
    color: {h: 10, s: 20, b: 30},
    effect: 0,
    ...overrides,
  };
}

const indicator: RgbIndicator = {
  enable: true,
  brightness: 60,
  hue: 10,
  saturation: 20,
};

type FakeOptions = {
  features?: DynamicFeature[];
  screenGetConfig?: () => Promise<ScreenConfig>;
  screenSetConfig?: (update: ScreenConfigUpdate) => Promise<ScreenConfig>;
  screenSetVuStyle?: (id: number, program: Uint8Array) => Promise<number>;
  knobGetConfig?: () => Promise<KnobConfig>;
  knobUpdatePref?: (pref: KnobPrefUpdate) => Promise<KnobPref>;
  knobSetLayout?: (layout: KnobLayout) => Promise<KnobConfig>;
  rgbGetState?: () => Promise<RgbState>;
  rgbSetState?: (state: RgbState) => Promise<RgbState>;
  rgbControl?: (command: RgbCommand) => Promise<RgbState>;
  rgbGetIndicator?: () => Promise<RgbIndicator>;
  rgbSetIndicator?: (indicator: RgbIndicator) => Promise<RgbIndicator>;
};

function createFakeDriver({
  features = ['screen', 'knob', 'rgb', 'rgbIndicator'],
  screenGetConfig,
  screenSetConfig,
  screenSetVuStyle,
  knobGetConfig,
  knobUpdatePref,
  knobSetLayout,
  rgbGetState,
  rgbSetState,
  rgbControl,
  rgbGetIndicator,
  rgbSetIndicator,
}: FakeOptions = {}) {
  const supported = new Set(features);
  const calls = {
    screenGet: 0,
    screenSet: [] as ScreenConfigUpdate[],
    screenVuStyle: [] as Array<{id: number; program: Uint8Array}>,
    knobGet: 0,
    knobUpdate: [] as KnobPrefUpdate[],
    knobLayout: [] as KnobLayout[],
    rgbGetState: 0,
    rgbSetState: [] as RgbState[],
    rgbControl: [] as RgbCommand[],
    rgbOrder: [] as Array<'setState' | 'control'>,
    rgbGetIndicator: 0,
    rgbSetIndicator: [] as RgbIndicator[],
  };

  const driver = {
    supports: (feature: DynamicFeature) => supported.has(feature),
    screen: {
      getConfig: async () => {
        calls.screenGet++;
        return screenGetConfig ? screenGetConfig() : screenConfig();
      },
      setConfig: (update: ScreenConfigUpdate) => {
        calls.screenSet.push(update);
        return screenSetConfig
          ? screenSetConfig(update)
          : Promise.resolve({...screenConfig(), ...update});
      },
      setVuStyle: (id: number, program: Uint8Array) => {
        calls.screenVuStyle.push({id, program});
        return screenSetVuStyle
          ? screenSetVuStyle(id, program)
          : Promise.resolve(id);
      },
    },
    knob: {
      getConfig: async () => {
        calls.knobGet++;
        return knobGetConfig ? knobGetConfig() : knobConfig();
      },
      updatePref: (pref: KnobPrefUpdate) => {
        calls.knobUpdate.push(pref);
        return knobUpdatePref
          ? knobUpdatePref(pref)
          : Promise.resolve({
              ...knobConfig().prefs[0],
              ...pref,
            });
      },
      setLayout: (layout: KnobLayout) => {
        calls.knobLayout.push(layout);
        return knobSetLayout
          ? knobSetLayout(layout)
          : Promise.resolve(knobConfig());
      },
    },
    rgb: {
      getState: async () => {
        calls.rgbGetState++;
        return rgbGetState ? rgbGetState() : rgbState();
      },
      setState: (state: RgbState) => {
        calls.rgbSetState.push(state);
        calls.rgbOrder.push('setState');
        return rgbSetState ? rgbSetState(state) : Promise.resolve(state);
      },
      control: (command: RgbCommand) => {
        calls.rgbControl.push(command);
        calls.rgbOrder.push('control');
        return rgbControl ? rgbControl(command) : Promise.resolve(rgbState());
      },
      getIndicator: async () => {
        calls.rgbGetIndicator++;
        return rgbGetIndicator ? rgbGetIndicator() : indicator;
      },
      setIndicator: (next: RgbIndicator) => {
        calls.rgbSetIndicator.push(next);
        return rgbSetIndicator ? rgbSetIndicator(next) : Promise.resolve(next);
      },
    },
  } as unknown as DynamicDriver;

  return {driver, calls};
}

function createHost(
  driver: DynamicDriver,
  signal = new AbortController().signal,
  options: Omit<CreateDynamicResourceHostOptions, 'driver' | 'signal'> = {},
): DynamicResourceHost {
  return createDynamicResourceHost({driver, signal, ...options});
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

async function flushMicrotasks() {
  for (let index = 0; index < 8; index++) await Promise.resolve();
}

test('shares stable resources and one load across tab subscribers', async () => {
  const {driver, calls} = createFakeDriver();
  const host = createHost(driver);
  expect(host.screen.resource).toBeDefined();
  expect(host.knob.resource).toBeDefined();
  expect(host.rgb.resource).toBeDefined();
  expect(host.screen.resource.loading).toBe(true);

  const observations: string[] = [];
  const unsubscribeScreen = host.screen.resource.subscribe(() =>
    observations.push('screen'),
  );
  const unsubscribeSettings = host.screen.resource.subscribe(() =>
    observations.push('settings'),
  );

  host.screen.ensureLoaded();
  host.screen.ensureLoaded();
  expect(host.screen.resource.loading).toBe(true);
  await sleep(0);

  expect(calls.screenGet).toBe(1);
  expect(host.screen.resource.value).toEqual(screenConfig());
  expect(host.screen.resource.loading).toBe(false);
  expect(host.screen.resource.error).toBe('');
  expect(observations).toContain('screen');
  expect(observations).toContain('settings');

  unsubscribeScreen();
  unsubscribeSettings();
  host.dispose();
});

test('loads knob and rgb config once for repeated subscribers', async () => {
  const {driver, calls} = createFakeDriver();
  const host = createHost(driver);

  host.knob.ensureLoaded();
  host.knob.ensureLoaded();
  host.rgb.ensureLoaded();
  host.rgb.ensureLoaded();
  await sleep(0);

  expect(calls.knobGet).toBe(1);
  expect(calls.rgbGetState).toBe(1);
  expect(calls.rgbGetIndicator).toBe(1);
  expect(host.knob.resource.value).toEqual(knobConfig());
  expect(host.rgb.resource.value).toEqual({
    state: rgbState(),
    indicator,
  });
  host.dispose();
});

test('skips RGB indicator read when the feature is unavailable', async () => {
  const {driver, calls} = createFakeDriver({features: ['rgb']});
  const host = createHost(driver);

  host.rgb.ensureLoaded();
  await sleep(0);

  expect(calls.rgbGetState).toBe(1);
  expect(calls.rgbGetIndicator).toBe(0);
  expect(host.rgb.resource.value).toEqual({state: rgbState()});
  host.dispose();
});

test('skips resources for unsupported configs', async () => {
  const {driver, calls} = createFakeDriver({features: []});
  const host = createHost(driver);

  expect(host.screen.resource.loading).toBe(false);
  expect(host.knob.resource.loading).toBe(false);
  expect(host.rgb.resource.loading).toBe(false);

  host.screen.ensureLoaded();
  host.knob.ensureLoaded();
  host.rgb.ensureLoaded();
  await sleep(0);

  expect(calls.screenGet).toBe(0);
  expect(calls.knobGet).toBe(0);
  expect(calls.rgbGetState).toBe(0);
  expect(host.screen.resource.value).toBeUndefined();
  expect(host.screen.resource.loading).toBe(false);
  host.dispose();
});

test('shares screen and knob update wiring through the host', async () => {
  const {driver, calls} = createFakeDriver();
  const host = createHost(driver);
  host.screen.ensureLoaded();
  host.knob.ensureLoaded();
  await sleep(0);

  host.screen.updates.queue({language: 1}, true);
  host.knob.prefUpdates.queue({layerId: 0, active: true, ppr: 36}, true);
  await sleep(0);

  expect(calls.screenSet).toEqual([{language: 1}]);
  expect(calls.knobUpdate).toEqual([{layerId: 0, active: true, ppr: 36}]);
  expect(host.screen.resource.value?.language).toBe(1);
  expect(host.knob.resource.value?.prefs[0].ppr).toBe(36);
  host.dispose();
});

test('debounced writes survive subscriber unmount and remount', async () => {
  const {driver, calls} = createFakeDriver();
  const host = createHost(driver);
  host.screen.ensureLoaded();
  host.knob.ensureLoaded();
  host.rgb.ensureLoaded();
  await sleep(0);

  let unsubscribe = host.screen.resource.subscribe(() => {});
  host.screen.updates.queue({longPressMs: 750});
  unsubscribe();

  unsubscribe = host.knob.resource.subscribe(() => {});
  host.knob.prefUpdates.queue({layerId: 0, active: true, ppr: 48});
  unsubscribe();

  unsubscribe = host.rgb.resource.subscribe(() => {});
  host.rgb.stateWrites.queue({
    ...rgbState(),
    color: {h: 10, s: 20, b: 80},
  });
  unsubscribe();

  expect(calls.screenSet).toEqual([]);
  expect(calls.knobUpdate).toEqual([]);
  expect(calls.rgbSetState).toEqual([]);

  const remounted = [
    host.screen.resource.subscribe(() => {}),
    host.knob.resource.subscribe(() => {}),
    host.rgb.resource.subscribe(() => {}),
  ];
  expect(host.screen.resource.value?.longPressMs).toBe(750);
  expect(host.knob.resource.value?.prefs[0].ppr).toBe(48);
  expect(host.rgb.resource.value?.state?.color?.b).toBe(80);

  await sleep(150);
  expect(calls.screenSet).toEqual([{longPressMs: 750}]);
  expect(calls.knobUpdate).toEqual([{layerId: 0, active: true, ppr: 48}]);
  expect(calls.rgbSetState).toEqual([
    {...rgbState(), color: {h: 10, s: 20, b: 80}},
  ]);

  for (const stop of remounted) stop();
  host.dispose();
});

test('shares loading and error state across subscribers', async () => {
  const pending = deferred<ScreenConfig>();
  const {driver} = createFakeDriver({
    screenGetConfig: () => pending.promise,
  });
  const host = createHost(driver);
  const updates: Array<{tab: string; loading: boolean; error: string}> = [];
  const subscribe = (tab: string) =>
    host.screen.resource.subscribe(() => {
      const {loading, error} = host.screen.resource;
      updates.push({tab, loading, error});
    });
  const unsubscribeScreen = subscribe('screen');
  const unsubscribeSettings = subscribe('settings');

  expect(host.screen.resource.getSnapshot()).toEqual({
    value: undefined,
    loading: true,
    error: '',
  });
  host.screen.ensureLoaded();
  expect(host.screen.resource.loading).toBe(true);

  pending.reject(new Error('screen offline'));
  await sleep(0);

  expect(host.screen.resource.getSnapshot()).toEqual({
    value: undefined,
    loading: false,
    error: 'screen offline',
  });
  expect(
    updates.filter((entry) => entry.tab === 'screen').slice(-1)[0],
  ).toEqual({tab: 'screen', loading: false, error: 'screen offline'});
  expect(
    updates.filter((entry) => entry.tab === 'settings').slice(-1)[0],
  ).toEqual({tab: 'settings', loading: false, error: 'screen offline'});

  unsubscribeScreen();
  unsubscribeSettings();
  host.dispose();
});

test('dispose flushes pending writes once and stops every resource', async () => {
  const {driver, calls} = createFakeDriver();
  const host = createHost(driver);
  host.screen.ensureLoaded();
  await sleep(0);

  host.screen.updates.queue({wpmWindowS: 9});
  host.screen.updates.queue({longPressMs: 600});
  host.dispose();
  host.dispose();
  await sleep(130);

  expect(calls.screenSet).toEqual([{wpmWindowS: 9, longPressMs: 600}]);
  expect(host.screen.resource.isAlive()).toBe(false);
  expect(host.screen.resource.isActive()).toBe(false);
  expect(host.knob.resource.isAlive()).toBe(false);
  expect(host.rgb.resource.isAlive()).toBe(false);

  host.screen.updates.queue({page: 2}, true);
  await sleep(0);
  expect(calls.screenSet).toHaveLength(1);
});

test('abort and dispose drop pending debounced writes', async () => {
  const {driver, calls} = createFakeDriver();
  const controller = new AbortController();
  const host = createHost(driver, controller.signal);
  host.screen.ensureLoaded();
  await sleep(0);

  expect(host.screen.resource.isActive()).toBe(true);
  host.screen.updates.queue({longPressMs: 700});
  expect(calls.screenSet).toEqual([]);
  controller.abort();
  expect(host.screen.resource.isActive()).toBe(false);
  host.dispose();
  host.dispose();
  await sleep(130);

  expect(calls.screenSet).toEqual([]);
  expect(host.screen.resource.error).toBe('');
  expect(host.screen.resource.isAlive()).toBe(false);
  expect(host.screen.resource.isActive()).toBe(false);
});

test('abort and dispose ignore in-flight send confirmations and failures', async () => {
  const request = deferred<ScreenConfig>();
  const {driver, calls} = createFakeDriver({
    screenSetConfig: () => request.promise,
  });
  const controller = new AbortController();
  const host = createHost(driver, controller.signal);
  host.screen.ensureLoaded();
  await sleep(0);

  host.screen.updates.queue({longPressMs: 700}, true);
  expect(calls.screenSet).toHaveLength(1);
  expect(host.screen.resource.value?.longPressMs).toBe(700);

  controller.abort();
  host.dispose();
  request.resolve(screenConfig({longPressMs: 999}));
  await sleep(0);

  expect(host.screen.resource.value?.longPressMs).toBe(700);

  const failure = deferred<ScreenConfig>();
  const failing = createFakeDriver({
    screenSetConfig: () => failure.promise,
  });
  const failingController = new AbortController();
  const failingHost = createHost(failing.driver, failingController.signal);
  failingHost.screen.ensureLoaded();
  await sleep(0);

  failingHost.screen.updates.queue({longPressMs: 800}, true);
  expect(failing.calls.screenSet).toHaveLength(1);
  failingController.abort();
  failingHost.dispose();
  failure.reject(new Error('late failure'));
  await sleep(0);

  expect(failingHost.screen.resource.error).toBe('');
});

test('reconnect creates fresh resources and queues', async () => {
  const first = createFakeDriver();
  const firstController = new AbortController();
  const firstHost = createHost(first.driver, firstController.signal);
  firstHost.screen.ensureLoaded();
  await sleep(0);
  firstHost.screen.updates.queue({page: 1}, true);
  await sleep(0);
  expect(firstHost.screen.resource.value?.page).toBe(1);
  firstController.abort();
  firstHost.dispose();

  const second = createFakeDriver();
  const secondController = new AbortController();
  const secondHost = createHost(second.driver, secondController.signal);
  expect(secondHost.screen.resource).not.toBe(firstHost.screen.resource);
  expect(secondHost.screen.resource.value).toBeUndefined();
  expect(secondHost.screen.resource.loading).toBe(true);

  secondHost.screen.ensureLoaded();
  await sleep(0);
  expect(second.calls.screenGet).toBe(1);
  expect(secondHost.screen.resource.value?.page).toBe(0);
  secondHost.dispose();
});

test('does not retry a failed config load', async () => {
  let attempts = 0;
  const {driver} = createFakeDriver({
    screenGetConfig: async () => {
      attempts++;
      throw new Error('screen offline');
    },
  });
  const host = createHost(driver);

  host.screen.ensureLoaded();
  await sleep(0);
  expect(host.screen.resource.error).toBe('screen offline');
  expect(host.screen.resource.loading).toBe(false);

  host.screen.ensureLoaded();
  await sleep(0);

  expect(attempts).toBe(1);
  expect(host.screen.resource.error).toBe('screen offline');
  host.dispose();
});

test('scopes knob pref updates to their layer and flushes on layer change', async () => {
  const {driver, calls} = createFakeDriver({
    knobGetConfig: async () =>
      knobConfig({
        prefs: [
          {layerId: 0, active: true, mode: 2, ppr: 24},
          {layerId: 1, active: true, mode: 2, ppr: 24},
        ],
      }),
  });
  const host = createHost(driver);
  host.knob.ensureLoaded();
  await sleep(0);

  host.knob.prefUpdates.queue({layerId: 1, active: true, ppr: 48});
  expect(host.knob.resource.value?.prefs[0].ppr).toBe(24);
  expect(host.knob.resource.value?.prefs[1].ppr).toBe(48);

  host.knob.prefUpdates.queue({layerId: 0, active: true, ppr: 36}, true);
  await sleep(0);

  expect(calls.knobUpdate).toEqual([
    {layerId: 1, active: true, ppr: 48},
    {layerId: 0, active: true, ppr: 36},
  ]);
  expect(host.knob.resource.value?.prefs[0].ppr).toBe(36);
  expect(host.knob.resource.value?.prefs[1].ppr).toBe(48);
  host.dispose();
});

test('keeps a flushed knob layer confirmation after another layer write is queued', async () => {
  const layerOne = deferred<KnobPref>();
  const layerZero = deferred<KnobPref>();
  let call = 0;
  const {driver} = createFakeDriver({
    knobGetConfig: async () =>
      knobConfig({
        prefs: [
          {layerId: 0, active: true, mode: 2, ppr: 24},
          {layerId: 1, active: true, mode: 2, ppr: 24},
        ],
      }),
    knobUpdatePref: () => (call++ === 0 ? layerOne.promise : layerZero.promise),
  });
  const host = createHost(driver);
  host.knob.ensureLoaded();
  await sleep(0);

  host.knob.prefUpdates.queue({layerId: 1, active: true, mode: 2, ppr: 48});
  host.knob.prefUpdates.queue(
    {layerId: 0, active: true, mode: 2, ppr: 36},
    true,
  );

  layerOne.resolve({layerId: 1, active: false, mode: 2, ppr: 55});
  await sleep(0);
  expect(host.knob.resource.value?.prefs[1]).toEqual({
    layerId: 1,
    active: false,
    mode: 2,
    ppr: 55,
  });

  layerZero.resolve({layerId: 0, active: true, mode: 2, ppr: 40});
  await sleep(0);
  expect(host.knob.resource.value?.prefs[0]).toEqual({
    layerId: 0,
    active: true,
    mode: 2,
    ppr: 40,
  });
  expect(host.knob.resource.value?.prefs[1]).toEqual({
    layerId: 1,
    active: false,
    mode: 2,
    ppr: 55,
  });
  host.dispose();
});

test('applies indicator writes optimistically and confirms results', async () => {
  const request = deferred<RgbIndicator>();
  const {driver, calls} = createFakeDriver({
    rgbSetIndicator: () => request.promise,
  });
  const host = createHost(driver);
  host.rgb.ensureLoaded();
  await sleep(0);

  host.rgb.indicatorWrites.queue({brightness: 90}, true);
  expect(calls.rgbSetIndicator).toEqual([{brightness: 90}]);
  expect(host.rgb.resource.value?.indicator).toEqual({
    ...indicator,
    brightness: 90,
  });

  request.resolve({...indicator, brightness: 90, enable: false});
  await sleep(0);
  expect(host.rgb.resource.value?.indicator).toEqual({
    ...indicator,
    brightness: 90,
    enable: false,
  });
  host.dispose();
});

test('control flushes pending state edits and keeps the command reply authoritative', async () => {
  const edit = deferred<RgbState>();
  const command = deferred<RgbState>();
  const {driver, calls} = createFakeDriver({
    rgbSetState: () => edit.promise,
    rgbControl: () => command.promise,
  });
  const host = createHost(driver);
  host.rgb.ensureLoaded();
  await sleep(0);

  host.rgb.applyState({color: {b: 80}});
  expect(calls.rgbSetState).toEqual([]);

  const running = host.rgb.control(7);
  expect(calls.rgbOrder).toEqual(['setState', 'control']);
  expect(calls.rgbControl).toEqual([7]);
  expect(calls.rgbSetState).toEqual([
    {...rgbState(), color: {h: 10, s: 20, b: 80}},
  ]);

  const reply = {...rgbState(), color: {h: 10, s: 20, b: 90}};
  command.resolve(reply);
  expect(await running).toEqual(reply);
  expect(host.rgb.resource.value?.state).toEqual(reply);

  edit.resolve({...rgbState(), color: {h: 10, s: 20, b: 80}});
  await sleep(150);
  expect(host.rgb.resource.value?.state).toEqual(reply);
  expect(calls.rgbSetState).toHaveLength(1);
  expect(calls.rgbControl).toEqual([7]);
  host.dispose();
});

test('control flushes a queued effect edit before the command', async () => {
  const reply: RgbState = {...rgbState(), effect: 3};
  const {driver, calls} = createFakeDriver({
    rgbControl: async () => reply,
  });
  const host = createHost(driver);
  host.rgb.ensureLoaded();
  await sleep(0);

  host.rgb.applyState({effect: 2});
  const result = await host.rgb.control(11);

  expect(result).toEqual(reply);
  expect(calls.rgbOrder).toEqual(['setState', 'control']);
  expect(calls.rgbSetState).toEqual([{...rgbState(), effect: 2}]);
  expect(calls.rgbControl).toEqual([11]);
  expect(host.rgb.resource.value?.state).toEqual(reply);
  host.dispose();
});

test('action controls apply the command reply without pending edits', async () => {
  const reply = {...rgbState(), on: false};
  const {driver, calls} = createFakeDriver({
    rgbControl: async () => reply,
  });
  const host = createHost(driver);
  host.rgb.ensureLoaded();
  await sleep(0);

  expect(await host.rgb.control(2)).toEqual(reply);
  expect(calls.rgbControl).toEqual([2]);
  expect(host.rgb.resource.value?.state).toEqual(reply);
  expect(host.rgb.resource.error).toBe('');
  host.dispose();
});

test('applyState patches the latest optimistic state and confirms the queued state', async () => {
  const request = deferred<RgbState>();
  const {driver, calls} = createFakeDriver({
    rgbSetState: () => request.promise,
  });
  const host = createHost(driver);
  host.rgb.ensureLoaded();
  await sleep(0);

  host.rgb.applyState({color: {b: 80}});
  expect(host.rgb.resource.value?.state).toEqual({
    ...rgbState(),
    color: {h: 10, s: 20, b: 80},
  });
  host.rgb.applyState({effect: 1});
  expect(host.rgb.resource.value?.state).toEqual({
    ...rgbState(),
    color: {h: 10, s: 20, b: 80},
    effect: 1,
  });
  expect(calls.rgbSetState).toEqual([]);

  await sleep(150);
  expect(calls.rgbSetState).toEqual([
    {...rgbState(), color: {h: 10, s: 20, b: 80}, effect: 1},
  ]);

  const confirmed: RgbState = {on: true, color: {h: 1, s: 2, b: 3}, effect: 2};
  request.resolve(confirmed);
  await sleep(0);
  expect(host.rgb.resource.value?.state).toEqual(confirmed);
  host.dispose();
});

test('RGB readback speed flows through state patches and absolute setState', async () => {
  const initial = rgbState({speed: 3});
  const {driver, calls} = createFakeDriver({
    features: ['rgb', 'rgbSpeed'],
    rgbGetState: async () => initial,
  });
  const host = createHost(driver);
  host.rgb.ensureLoaded();
  await sleep(0);
  expect(host.rgb.resource.value?.state).toEqual(initial);

  host.rgb.applyState({speed: 5});
  expect(host.rgb.resource.value?.state).toEqual({...initial, speed: 5});
  await sleep(150);
  expect(calls.rgbSetState).toEqual([{...initial, speed: 5}]);
  host.dispose();
});

test('control failures surface through the resource error sink', async () => {
  const {driver, calls} = createFakeDriver({
    rgbControl: async () => {
      throw new Error('control failed');
    },
  });
  const host = createHost(driver);
  host.rgb.ensureLoaded();
  await sleep(0);

  expect(await host.rgb.control(7)).toBeUndefined();
  expect(calls.rgbControl).toEqual([7]);
  expect(host.rgb.resource.error).toBe('control failed');
  expect(host.rgb.resource.value?.state).toEqual(rgbState());
  host.dispose();
});

test('queues overlapping control commands in order', async () => {
  const first = deferred<RgbState>();
  const second = deferred<RgbState>();
  const replies = [first, second];
  let index = 0;
  const {driver, calls} = createFakeDriver({
    rgbControl: () => replies[index++].promise,
  });
  const host = createHost(driver);
  host.rgb.ensureLoaded();
  await sleep(0);

  const running = host.rgb.control(9);
  expect(calls.rgbControl).toEqual([9]);
  const queued = host.rgb.control(9);
  expect(calls.rgbControl).toEqual([9]);

  first.resolve(rgbState());
  expect(await running).toEqual(rgbState());
  await sleep(0);
  expect(calls.rgbControl).toEqual([9, 9]);

  second.resolve({...rgbState(), on: false});
  expect(await queued).toEqual({...rgbState(), on: false});
  host.dispose();
});

test('applyIndicator queues optimistic patches through the indicator writes', async () => {
  const request = deferred<RgbIndicator>();
  const {driver, calls} = createFakeDriver({
    rgbSetIndicator: () => request.promise,
  });
  const host = createHost(driver);
  host.rgb.ensureLoaded();
  await sleep(0);

  host.rgb.applyIndicator({brightness: 75});
  expect(calls.rgbSetIndicator).toEqual([]);
  expect(host.rgb.resource.value?.indicator).toEqual({
    ...indicator,
    brightness: 75,
  });

  await sleep(150);
  expect(calls.rgbSetIndicator).toEqual([{brightness: 75}]);
  request.resolve({...indicator, brightness: 75});
  await sleep(0);
  expect(host.rgb.resource.value?.indicator).toEqual({
    ...indicator,
    brightness: 75,
  });
  host.dispose();
});

test('applyIndicator sends immediate patches right away', async () => {
  const {driver, calls} = createFakeDriver();
  const host = createHost(driver);
  host.rgb.ensureLoaded();
  await sleep(0);

  host.rgb.applyIndicator({enable: false}, true);
  expect(calls.rgbSetIndicator).toEqual([{enable: false}]);
  await sleep(0);
  expect(host.rgb.resource.value?.indicator).toEqual({
    ...indicator,
    enable: false,
  });
  host.dispose();
});

test('ignores ensureLoaded after abort or dispose', async () => {
  const controller = new AbortController();
  const {driver, calls} = createFakeDriver();
  const abortedHost = createHost(driver, controller.signal);
  controller.abort();
  abortedHost.screen.ensureLoaded();
  await sleep(0);
  expect(calls.screenGet).toBe(0);
  abortedHost.dispose();

  const disposedHost = createHost(driver);
  disposedHost.dispose();
  disposedHost.screen.ensureLoaded();
  await sleep(0);
  expect(calls.screenGet).toBe(0);
});

test('host refresh updates the shared screen config on the injected scheduler interval', async () => {
  let current = screenConfig({page: 1 as ScreenConfig['page']});
  const {driver, calls} = createFakeDriver({
    screenGetConfig: async () => current,
  });
  const scheduler = createFakeScheduler();
  const visibility = createFakeVisibility('visible');
  const host = createHost(driver, undefined, {
    screenSync: {
      intervalMs: 1234,
      scheduler: scheduler.scheduler,
      visibility: visibility.visibility,
    },
  });

  host.screen.ensureLoaded();
  await flushMicrotasks();
  expect(calls.screenGet).toBe(1);
  expect(host.screen.resource.value?.page).toBe(1);
  expect(scheduler.active()).toHaveLength(1);
  expect(scheduler.active()[0].delayMs).toBe(1234);

  current = screenConfig({page: 2 as ScreenConfig['page']});
  scheduler.tick();
  await flushMicrotasks();
  expect(calls.screenGet).toBe(2);
  expect(host.screen.resource.value?.page).toBe(2);

  const settingsValues: ScreenConfig[] = [];
  const unsubscribe = host.screen.resource.subscribe(() =>
    settingsValues.push(host.screen.resource.value as ScreenConfig),
  );
  current = screenConfig({page: 0});
  scheduler.tick();
  await flushMicrotasks();
  expect(settingsValues.at(-1)?.page).toBe(0);

  unsubscribe();
  host.dispose();
});

test('host refresh honors injected visibility', async () => {
  let page = 0;
  const {driver, calls} = createFakeDriver({
    screenGetConfig: async () =>
      screenConfig({page: (page++ % 3) as ScreenConfig['page']}),
  });
  const scheduler = createFakeScheduler();
  const visibility = createFakeVisibility('hidden');
  const host = createHost(driver, undefined, {
    screenSync: {
      scheduler: scheduler.scheduler,
      visibility: visibility.visibility,
    },
  });

  host.screen.ensureLoaded();
  await flushMicrotasks();
  expect(calls.screenGet).toBe(1);
  expect(host.screen.resource.value?.page).toBe(0);

  scheduler.tick();
  await flushMicrotasks();
  expect(calls.screenGet).toBe(1);

  visibility.set('visible');
  await flushMicrotasks();
  expect(calls.screenGet).toBe(2);
  expect(host.screen.resource.value?.page).toBe(1);

  visibility.set('hidden');
  scheduler.tick();
  await flushMicrotasks();
  expect(calls.screenGet).toBe(2);

  visibility.set('visible');
  await flushMicrotasks();
  expect(calls.screenGet).toBe(3);
  expect(host.screen.resource.value?.page).toBe(2);

  host.dispose();
  expect(scheduler.active()).toHaveLength(0);
  expect(visibility.listeners.size).toBe(0);
});

test('skips refresh while the screen resource is loading', async () => {
  const pending = deferred<ScreenConfig>();
  let call = 0;
  const {driver, calls} = createFakeDriver({
    screenGetConfig: () =>
      call++ === 0
        ? pending.promise
        : Promise.resolve(screenConfig({page: 2 as ScreenConfig['page']})),
  });
  const scheduler = createFakeScheduler();
  const visibility = createFakeVisibility('visible');
  const host = createHost(driver, undefined, {
    screenSync: {
      scheduler: scheduler.scheduler,
      visibility: visibility.visibility,
    },
  });

  expect(calls.screenGet).toBe(0);
  scheduler.tick();
  await flushMicrotasks();
  expect(calls.screenGet).toBe(0);

  host.screen.ensureLoaded();
  expect(calls.screenGet).toBe(1);
  scheduler.tick();
  await flushMicrotasks();
  expect(calls.screenGet).toBe(1);

  pending.resolve(screenConfig({page: 1 as ScreenConfig['page']}));
  await flushMicrotasks();
  expect(host.screen.resource.loading).toBe(false);
  expect(host.screen.resource.value?.page).toBe(1);

  scheduler.tick();
  await flushMicrotasks();
  expect(calls.screenGet).toBe(2);
  expect(host.screen.resource.value?.page).toBe(2);

  host.dispose();
});

test('skips refresh while screen updates are pending, in-flight or exclusive', async () => {
  const writes: Array<ReturnType<typeof deferred<ScreenConfig>>> = [];
  const {driver, calls} = createFakeDriver({
    screenSetConfig: () => {
      const request = deferred<ScreenConfig>();
      writes.push(request);
      return request.promise;
    },
  });
  const scheduler = createFakeScheduler();
  const visibility = createFakeVisibility('visible');
  const host = createHost(driver, undefined, {
    screenSync: {
      scheduler: scheduler.scheduler,
      visibility: visibility.visibility,
    },
  });
  host.screen.ensureLoaded();
  await flushMicrotasks();
  expect(calls.screenGet).toBe(1);

  host.screen.updates.queue({longPressMs: 750});
  scheduler.tick();
  await flushMicrotasks();
  expect(calls.screenGet).toBe(1);
  expect(calls.screenSet).toEqual([]);

  host.screen.updates.flush();
  expect(calls.screenSet).toEqual([{longPressMs: 750}]);
  scheduler.tick();
  await flushMicrotasks();
  expect(calls.screenGet).toBe(1);

  writes[0].resolve(screenConfig({longPressMs: 750}));
  await flushMicrotasks();
  expect(host.screen.updates.busy).toBe(false);

  const exclusive = deferred<ScreenConfig>();
  const running = host.screen.updates.runExclusive(() => exclusive.promise);
  scheduler.tick();
  await flushMicrotasks();
  expect(calls.screenGet).toBe(1);

  exclusive.resolve(screenConfig({longPressMs: 750}));
  expect(await running).toEqual(screenConfig({longPressMs: 750}));
  scheduler.tick();
  await flushMicrotasks();
  expect(calls.screenGet).toBe(2);

  host.dispose();
});

test('aborted hosts do not schedule refresh and abort stops it without late updates', async () => {
  const scheduler = createFakeScheduler();
  const visibility = createFakeVisibility('visible');
  const aborted = new AbortController();
  aborted.abort();
  const preAborted = createFakeDriver();
  const preAbortedHost = createHost(preAborted.driver, aborted.signal, {
    screenSync: {
      scheduler: scheduler.scheduler,
      visibility: visibility.visibility,
    },
  });
  expect(scheduler.active()).toHaveLength(0);
  expect(visibility.listeners.size).toBe(0);
  preAbortedHost.screen.ensureLoaded();
  await flushMicrotasks();
  expect(preAborted.calls.screenGet).toBe(0);
  preAbortedHost.dispose();

  const refresh = deferred<ScreenConfig>();
  let call = 0;
  const live = createFakeDriver({
    screenGetConfig: () =>
      call++ === 0
        ? Promise.resolve(screenConfig({page: 1 as ScreenConfig['page']}))
        : refresh.promise,
  });
  const controller = new AbortController();
  const host = createHost(live.driver, controller.signal, {
    screenSync: {
      scheduler: scheduler.scheduler,
      visibility: visibility.visibility,
    },
  });
  host.screen.ensureLoaded();
  await flushMicrotasks();
  expect(live.calls.screenGet).toBe(1);
  expect(host.screen.resource.value?.page).toBe(1);

  scheduler.tick();
  await flushMicrotasks();
  expect(live.calls.screenGet).toBe(2);

  controller.abort();
  expect(scheduler.active()).toHaveLength(0);
  expect(host.screen.resource.isActive()).toBe(false);

  refresh.resolve(screenConfig({page: 2 as ScreenConfig['page']}));
  await flushMicrotasks();
  expect(host.screen.resource.value?.page).toBe(1);

  scheduler.tick();
  await flushMicrotasks();
  expect(live.calls.screenGet).toBe(2);

  host.dispose();
  expect(scheduler.active()).toHaveLength(0);
  expect(visibility.listeners.size).toBe(0);
});

test('dispose stops refresh and ignores a late refresh result', async () => {
  const refresh = deferred<ScreenConfig>();
  let call = 0;
  const {driver, calls} = createFakeDriver({
    screenGetConfig: () =>
      call++ === 0
        ? Promise.resolve(screenConfig({page: 1 as ScreenConfig['page']}))
        : refresh.promise,
  });
  const scheduler = createFakeScheduler();
  const visibility = createFakeVisibility('visible');
  const host = createHost(driver, undefined, {
    screenSync: {
      scheduler: scheduler.scheduler,
      visibility: visibility.visibility,
    },
  });
  host.screen.ensureLoaded();
  await flushMicrotasks();
  scheduler.tick();
  await flushMicrotasks();
  expect(calls.screenGet).toBe(2);

  host.dispose();
  expect(scheduler.active()).toHaveLength(0);
  expect(visibility.listeners.size).toBe(0);

  refresh.resolve(screenConfig({page: 2 as ScreenConfig['page']}));
  await flushMicrotasks();
  expect(host.screen.resource.value?.page).toBe(1);
  expect(host.screen.resource.error).toBe('');
  expect(calls.screenGet).toBe(2);
});

test('does not schedule refresh for unsupported screen drivers', async () => {
  const scheduler = createFakeScheduler();
  const visibility = createFakeVisibility('visible');
  const {driver, calls} = createFakeDriver({features: ['knob']});
  const host = createHost(driver, undefined, {
    screenSync: {
      scheduler: scheduler.scheduler,
      visibility: visibility.visibility,
    },
  });

  expect(scheduler.active()).toHaveLength(0);
  expect(visibility.listeners.size).toBe(0);
  scheduler.tick();
  host.screen.ensureLoaded();
  await flushMicrotasks();
  expect(calls.screenGet).toBe(0);
  host.dispose();
});

test('refresh failures stay non-intrusive and keep the resource error unchanged', async () => {
  let failRefresh = false;
  const {driver, calls} = createFakeDriver({
    screenGetConfig: async () => {
      if (failRefresh) throw new Error('refresh failed');
      return screenConfig();
    },
    screenSetConfig: async () => {
      throw new Error('write failed');
    },
  });
  const scheduler = createFakeScheduler();
  const visibility = createFakeVisibility('visible');
  const host = createHost(driver, undefined, {
    screenSync: {
      scheduler: scheduler.scheduler,
      visibility: visibility.visibility,
    },
  });
  host.screen.ensureLoaded();
  await flushMicrotasks();
  expect(host.screen.resource.error).toBe('');

  host.screen.updates.queue({longPressMs: 700}, true);
  await flushMicrotasks();
  expect(host.screen.resource.error).toBe('write failed');

  failRefresh = true;
  const readsBefore = calls.screenGet;
  scheduler.tick();
  await flushMicrotasks();
  expect(calls.screenGet).toBe(readsBefore + 1);
  expect(host.screen.resource.error).toBe('write failed');
  expect(host.screen.resource.value?.longPressMs).toBe(700);

  host.dispose();
});

test('host exposes stable screen and knob structural controls bound to their resources', async () => {
  const {driver, calls} = createFakeDriver({
    features: ['screen', 'screenPages', 'knob', 'knobLayout'],
  });
  const host = createHost(driver);
  host.screen.ensureLoaded();
  host.knob.ensureLoaded();
  await sleep(0);

  expect(host.screen.control).toBe(host.screen.control);
  expect(host.knob.control).toBe(host.knob.control);

  expect(await host.screen.control.applyVuStyle(2)).toBe(2);
  expect(calls.screenVuStyle).toHaveLength(1);
  expect(calls.screenVuStyle[0].id).toBe(2);
  expect(host.screen.resource.value?.vuStyleId).toBe(2);
  expect(host.screen.control.vuStyleBusy).toBe(false);

  host.screen.updates.queue({longPressMs: 750});
  expect(calls.screenSet).toEqual([]);
  expect(
    await host.screen.control.applyLayout([0, 2], [1]),
  ).toEqual(screenConfig({pageOrder: [0, 2, 1], pageDisabled: [1]}));
  expect(calls.screenSet).toEqual([
    {longPressMs: 750},
    {pageOrder: [0, 2, 1], pageDisabled: [1]},
  ]);

  host.knob.prefUpdates.queue({layerId: 0, active: true, ppr: 36});
  expect(calls.knobUpdate).toEqual([]);
  expect(
    await host.knob.control.applyLayout(
      [{layerId: 0, active: true, mode: 2, ppr: 24}],
      [{layerId: 1, active: true, mode: 2, ppr: 24, disabled: true}],
    ),
  ).toEqual(knobConfig());
  expect(calls.knobUpdate).toEqual([{layerId: 0, active: true, ppr: 36}]);
  expect(calls.knobLayout).toEqual([{order: [0, 1], disabled: [1]}]);
  expect(host.knob.control.layoutBusy).toBe(false);
  host.dispose();
});

test('host structural controls remain busy across subscriber churn and reset on reconnect', async () => {
  const styleRequest = deferred<number>();
  const {driver, calls} = createFakeDriver({
    screenSetVuStyle: () => styleRequest.promise,
  });
  const host = createHost(driver);
  host.screen.ensureLoaded();
  await sleep(0);

  const running = host.screen.control.applyVuStyle(3);
  expect(host.screen.control.vuStyleBusy).toBe(true);
  const unsubscribe = host.screen.resource.subscribe(() => {});
  unsubscribe();
  expect(host.screen.control.vuStyleBusy).toBe(true);

  styleRequest.resolve(3);
  expect(await running).toBe(3);
  expect(calls.screenVuStyle.map((call) => call.id)).toEqual([3]);
  expect(host.screen.control.vuStyleBusy).toBe(false);
  expect(host.screen.resource.value?.vuStyleId).toBe(3);
  host.dispose();

  const second = createFakeDriver();
  const secondHost = createHost(second.driver);
  expect(secondHost.screen.control).not.toBe(host.screen.control);
  expect(secondHost.knob.control).not.toBe(host.knob.control);
  expect(secondHost.screen.resource.value).toBeUndefined();
  expect(secondHost.screen.control.vuStyleBusy).toBe(false);
  secondHost.dispose();
});

test('host structural controls respect capability gates and route errors through the resource', async () => {
  const {driver, calls} = createFakeDriver({features: ['screen', 'knob']});
  const host = createHost(driver);

  expect(await host.screen.control.applyLayout([0, 2], [1])).toBeUndefined();
  expect(calls.screenSet).toEqual([]);
  expect(
    await host.knob.control.applyLayout(
      [{layerId: 0, active: true}],
      [{layerId: 1, active: true, disabled: true}],
    ),
  ).toBeUndefined();
  expect(calls.knobLayout).toEqual([]);
  host.dispose();

  const failing = createFakeDriver({
    features: ['screen', 'screenPages'],
    screenSetConfig: async () => {
      throw new Error('layout rejected');
    },
  });
  const failingHost = createHost(failing.driver);
  failingHost.screen.ensureLoaded();
  await sleep(0);

  expect(
    await failingHost.screen.control.applyLayout([0, 2], [1]),
  ).toBeUndefined();
  expect(failingHost.screen.resource.error).toBe('layout rejected');
  failingHost.dispose();
});
