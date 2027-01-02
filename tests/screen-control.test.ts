import {expect, test} from 'bun:test';
import {createDynamicResource} from '../src/utils/dynamic-resource';
import {createScreenControl} from '../src/utils/screen-control';
import {packScreenPages} from '../src/utils/screen-pages';
import {VU_STYLES} from '../src/utils/vu-styles';
import type {ScreenConfig, ScreenConfigUpdate} from '../src/utils/zmkx';
import {deferred} from './deferred';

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

type HarnessOptions = {
  hasPages?: boolean;
  initial?: ScreenConfig;
  setConfig?: (update: ScreenConfigUpdate) => Promise<ScreenConfig>;
  setVuStyle?: (id: number, program: Uint8Array) => Promise<number>;
};

function createHarness({
  hasPages = true,
  initial = screenConfig(),
  setConfig,
  setVuStyle,
}: HarnessOptions = {}) {
  const resource = createDynamicResource<ScreenConfig>({
    initialLoading: false,
  });
  resource.setValue(initial);
  const screenSets: ScreenConfigUpdate[] = [];
  const styleSets: Array<{id: number; program: Uint8Array}> = [];
  const updateWrites: ScreenConfigUpdate[] = [];
  const order: string[] = [];
  const updates = resource.write<ScreenConfigUpdate, ScreenConfig>({
    send: (update) => {
      order.push('update');
      updateWrites.push(update);
      return Promise.resolve({...screenConfig(), ...update});
    },
    clearError: true,
    errorMessage: 'Cannot update screen settings.',
  });
  const control = createScreenControl({
    resource,
    updates,
    screen: {
      setConfig: (update) => {
        order.push('layout');
        screenSets.push(update);
        return setConfig
          ? setConfig(update)
          : Promise.resolve({...screenConfig(), ...update});
      },
      setVuStyle: (id, program) => {
        styleSets.push({id, program});
        return setVuStyle ? setVuStyle(id, program) : Promise.resolve(id);
      },
    },
    hasPages,
  });
  return {
    resource,
    updates,
    control,
    screenSets,
    styleSets,
    updateWrites,
    order,
  };
}

test('applies a known VU style and merges the reply into the config', async () => {
  const pending = deferred<number>();
  const {control, resource, styleSets} = createHarness({
    setVuStyle: () => pending.promise,
  });
  const snapshots: Array<{vuStyleBusy: boolean; layoutBusy: boolean}> = [];
  control.subscribe(() => snapshots.push(control.getSnapshot()));

  const running = control.applyVuStyle(2);
  expect(control.vuStyleBusy).toBe(true);
  expect(control.layoutBusy).toBe(false);
  expect(control.getSnapshot()).toEqual({
    vuStyleBusy: true,
    layoutBusy: false,
  });
  expect(styleSets).toEqual([
    {id: 2, program: VU_STYLES.find((style) => style.id === 2)!.program},
  ]);

  pending.resolve(2);
  expect(await running).toBe(2);
  expect(control.vuStyleBusy).toBe(false);
  expect(control.getSnapshot()).toEqual({
    vuStyleBusy: false,
    layoutBusy: false,
  });
  expect(resource.value).toEqual(screenConfig({vuStyleId: 2}));
  expect(resource.error).toBe('');
  expect(snapshots).toEqual([
    {vuStyleBusy: true, layoutBusy: false},
    {vuStyleBusy: false, layoutBusy: false},
  ]);
});

test('ignores unknown VU style ids without touching the resource', async () => {
  const {control, resource, styleSets} = createHarness();
  resource.setError('keep');

  expect(await control.applyVuStyle(999)).toBeUndefined();
  expect(styleSets).toEqual([]);
  expect(control.vuStyleBusy).toBe(false);
  expect(resource.error).toBe('keep');
  expect(resource.value).toEqual(screenConfig());
});

test('keeps an undefined config undefined after a VU style reply', async () => {
  const {control, resource} = createHarness();
  resource.setValue(() => undefined);

  expect(await control.applyVuStyle(1)).toBe(1);
  expect(resource.value).toBeUndefined();
});

test('blocks overlapping VU style applies while one is in flight', async () => {
  const pending = deferred<number>();
  const {control, resource, styleSets} = createHarness({
    setVuStyle: () => pending.promise,
  });
  const first = control.applyVuStyle(2);
  resource.setError('existing');
  expect(await control.applyVuStyle(3)).toBeUndefined();
  expect(styleSets).toHaveLength(1);
  expect(styleSets[0].id).toBe(2);
  expect(resource.error).toBe('existing');

  pending.resolve(2);
  expect(await first).toBe(2);
  expect(control.vuStyleBusy).toBe(false);
  expect(resource.value?.vuStyleId).toBe(2);
  expect(resource.error).toBe('existing');
});

test('routes VU style failures to the resource with the expected fallback', async () => {
  let failure: unknown = new Error('style failed');
  const {control, resource} = createHarness({
    setVuStyle: async () => {
      throw failure;
    },
  });

  expect(await control.applyVuStyle(2)).toBeUndefined();
  expect(resource.error).toBe('style failed');
  expect(resource.value).toEqual(screenConfig());
  expect(control.vuStyleBusy).toBe(false);

  failure = new TypeError('unexpected');
  expect(await control.applyVuStyle(3)).toBeUndefined();
  expect(resource.error).toBe('Cannot apply VU style.');
});

test('clears prior errors on start and keeps errors raised during a VU style success', async () => {
  const pending = deferred<number>();
  const {control, resource} = createHarness({
    setVuStyle: () => pending.promise,
  });
  resource.setError('stale');
  const running = control.applyVuStyle(2);
  expect(resource.error).toBe('');

  resource.setError('concurrent');
  pending.resolve(2);
  expect(await running).toBe(2);
  expect(resource.error).toBe('concurrent');
});

test('packs the screen page layout and applies the config reply', async () => {
  const reply = screenConfig({
    pageOrder: [2, 0, 1],
    pageDisabled: [1],
    longPressMs: 700,
  });
  const {control, resource, screenSets} = createHarness({
    setConfig: async () => reply,
  });

  expect(await control.applyLayout([2, 0], [1])).toEqual(reply);
  expect(screenSets).toEqual([packScreenPages([2, 0], [1])]);
  expect(screenSets).toEqual([{pageOrder: [2, 0, 1], pageDisabled: [1]}]);
  expect(resource.value).toEqual(reply);
  expect(resource.error).toBe('');
});

test('ignores screen layout updates when pages are unsupported or the layout is invalid', async () => {
  const unsupported = createHarness({hasPages: false});
  expect(await unsupported.control.applyLayout([0, 2], [1])).toBeUndefined();
  expect(unsupported.screenSets).toEqual([]);
  expect(unsupported.control.layoutBusy).toBe(false);

  const invalid = createHarness();
  expect(await invalid.control.applyLayout([], [0, 1, 2])).toBeUndefined();
  expect(invalid.screenSets).toEqual([]);
  expect(invalid.control.layoutBusy).toBe(false);
  expect(invalid.resource.error).toBe('');
});

test('tracks layout busy state, single-flights commits and clears errors on success', async () => {
  const pending = deferred<ScreenConfig>();
  const {control, resource, screenSets} = createHarness({
    setConfig: () => pending.promise,
  });
  const snapshots: boolean[] = [];
  control.subscribe(() => snapshots.push(control.layoutBusy));

  const running = control.applyLayout([0, 2], [1]);
  expect(control.layoutBusy).toBe(true);
  resource.setError('existing');
  expect(await control.applyLayout([2, 0], [1])).toBeUndefined();
  expect(screenSets).toHaveLength(1);
  expect(resource.error).toBe('existing');

  const reply = screenConfig({pageOrder: [0, 2, 1], pageDisabled: [1]});
  pending.resolve(reply);
  expect(await running).toEqual(reply);
  expect(control.layoutBusy).toBe(false);
  expect(resource.value).toEqual(reply);
  expect(resource.error).toBe('');
  expect(snapshots).toEqual([true, false]);
});

test('routes layout failures with the expected fallback', async () => {
  let failure: unknown = new Error('layout failed');
  const {control, resource} = createHarness({
    setConfig: async () => {
      throw failure;
    },
  });
  resource.setError('stale');

  expect(await control.applyLayout([0, 2], [1])).toBeUndefined();
  expect(resource.error).toBe('layout failed');
  expect(resource.value).toEqual(screenConfig());
  expect(control.layoutBusy).toBe(false);

  failure = new TypeError('unexpected');
  expect(await control.applyLayout([0, 2], [1])).toBeUndefined();
  expect(resource.error).toBe('Cannot update screen pages.');
});

test('flushes queued screen updates before the structural layout write', async () => {
  const {control, updates, screenSets, updateWrites, order} = createHarness();
  updates.queue({longPressMs: 750});
  expect(updateWrites).toEqual([]);
  expect(screenSets).toEqual([]);

  await control.applyLayout([0, 2], [1]);
  expect(updateWrites).toEqual([{longPressMs: 750}]);
  expect(screenSets).toEqual([{pageOrder: [0, 2, 1], pageDisabled: [1]}]);
  expect(order).toEqual(['update', 'layout']);
});

test('runs the layout write exclusively through the screen queue', async () => {
  const pending = deferred<ScreenConfig>();
  const {control, resource, updates, screenSets} = createHarness({
    setConfig: () => pending.promise,
  });
  const running = control.applyLayout([0, 2], [1]);
  expect(updates.busy).toBe(true);

  updates.queue({longPressMs: 900});
  expect(resource.value?.longPressMs).toBe(900);
  pending.resolve(screenConfig({pageOrder: [0, 2, 1], pageDisabled: [1]}));
  expect(await running).toBeUndefined();
  expect(control.layoutBusy).toBe(false);
  expect(resource.value?.longPressMs).toBe(900);
  expect(resource.value?.pageOrder).toEqual([0, 1, 2]);
  expect(screenSets).toHaveLength(1);
  updates.invalidate();
});

test('resets layout busy state and drops stale results across stop and begin', async () => {
  const stale = deferred<ScreenConfig>();
  let call = 0;
  const reply = screenConfig({pageOrder: [0, 2, 1], pageDisabled: [1]});
  const {control, resource, screenSets} = createHarness({
    setConfig: () => {
      call++;
      return call === 1 ? stale.promise : Promise.resolve(reply);
    },
  });
  const snapshots: boolean[] = [];
  control.subscribe(() => snapshots.push(control.layoutBusy));

  const oldRun = control.applyLayout([0, 2], [1]);
  expect(control.layoutBusy).toBe(true);
  resource.stop();
  resource.begin();
  expect(control.layoutBusy).toBe(false);

  stale.resolve(screenConfig({pageOrder: [0, 1, 2], pageDisabled: []}));
  expect(await oldRun).toBeUndefined();
  expect(control.layoutBusy).toBe(false);
  expect(resource.value).toEqual(screenConfig());

  expect(await control.applyLayout([0, 2], [1])).toEqual(reply);
  expect(resource.value).toEqual(reply);
  expect(control.layoutBusy).toBe(false);
  expect(screenSets).toHaveLength(2);
  expect(snapshots).toEqual([true, false, true, false]);
});

test('resets VU style busy state and drops stale results across stop and begin', async () => {
  const stale = deferred<number>();
  let call = 0;
  const {control, resource, styleSets} = createHarness({
    setVuStyle: () => {
      call++;
      return call === 1 ? stale.promise : Promise.resolve(3);
    },
  });

  const oldRun = control.applyVuStyle(2);
  expect(control.vuStyleBusy).toBe(true);
  resource.stop();
  resource.begin();
  expect(control.vuStyleBusy).toBe(false);

  stale.resolve(2);
  expect(await oldRun).toBeUndefined();
  expect(control.vuStyleBusy).toBe(false);
  expect(resource.value).toEqual(screenConfig());

  expect(await control.applyVuStyle(3)).toBe(3);
  expect(control.vuStyleBusy).toBe(false);
  expect(resource.value?.vuStyleId).toBe(3);
  expect(styleSets).toHaveLength(2);
});
