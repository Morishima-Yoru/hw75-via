import {expect, test} from 'bun:test';
import {createDynamicResource} from '../src/utils/dynamic-resource';
import {createKnobControl} from '../src/utils/knob-control';
import {
  applyKnobPrefUpdate,
  mergeKnobPrefUpdate,
  packKnobLayout,
} from '../src/utils/knob-domain';
import type {
  KnobConfig,
  KnobLayout,
  KnobPref,
  KnobPrefUpdate,
} from '../src/utils/zmkx';
import {deferred} from './deferred';

function knobPref(overrides: Partial<KnobPref> = {}): KnobPref {
  return {layerId: 0, active: true, mode: 2, ppr: 24, ...overrides};
}

function knobConfig(overrides: Partial<KnobConfig> = {}): KnobConfig {
  return {
    demo: false,
    mode: 2,
    prefs: [knobPref({layerId: 0}), knobPref({layerId: 1})],
    ...overrides,
  };
}

type HarnessOptions = {
  hasLayout?: boolean;
  initial?: KnobConfig;
  setLayout?: (layout: KnobLayout) => Promise<KnobConfig>;
  updatePref?: (pref: KnobPrefUpdate) => Promise<KnobPref>;
};

function createHarness({
  hasLayout = true,
  initial = knobConfig(),
  setLayout,
  updatePref,
}: HarnessOptions = {}) {
  const resource = createDynamicResource<KnobConfig>({initialLoading: false});
  resource.setValue(initial);
  const calls = {
    order: [] as string[],
    prefWrites: [] as KnobPrefUpdate[],
    layouts: [] as KnobLayout[],
  };
  const prefUpdates = resource.write<KnobPrefUpdate, KnobPref>({
    send: (patch) => {
      calls.order.push('pref');
      calls.prefWrites.push(patch);
      return updatePref
        ? updatePref(patch)
        : Promise.resolve({
            layerId: patch.layerId,
            active: patch.active,
            ...patch,
          });
    },
    key: (patch) => patch.layerId,
    shouldFlushBefore: (pending, next) => pending.layerId !== next.layerId,
    optimistic: (config, patch) => applyKnobPrefUpdate(config, patch),
    confirmed: (config, updated) => mergeKnobPrefUpdate(config, updated),
    errorMessage: 'Cannot update knob preferences.',
  });
  const control = createKnobControl({
    resource,
    prefUpdates,
    knob: {
      setLayout: (layout) => {
        calls.order.push('layout');
        calls.layouts.push(layout);
        return setLayout ? setLayout(layout) : Promise.resolve(knobConfig());
      },
    },
    hasLayout,
  });
  return {resource, prefUpdates, control, calls};
}

test('packs the knob layout and applies the config reply', async () => {
  const reply = knobConfig({
    prefs: [
      knobPref({layerId: 1}),
      knobPref({layerId: 0, disabled: true}),
    ],
  });
  const {control, resource, calls} = createHarness({
    setLayout: async () => reply,
  });
  const snapshots: boolean[] = [];
  control.subscribe(() => snapshots.push(control.layoutBusy));
  const enabled = [knobPref({layerId: 1})];
  const disabled = [knobPref({layerId: 0, disabled: true})];

  expect(await control.applyLayout(enabled, disabled)).toEqual(reply);
  expect(calls.layouts).toEqual([packKnobLayout(enabled, disabled)]);
  expect(calls.layouts).toEqual([{order: [1, 0], disabled: [0]}]);
  expect(resource.value).toEqual(reply);
  expect(resource.error).toBe('');
  expect(control.layoutBusy).toBe(false);
  expect(snapshots).toEqual([true, false]);
});

test('ignores knob layout updates when layout is unsupported or busy', async () => {
  const unsupported = createHarness({hasLayout: false});
  expect(
    await unsupported.control.applyLayout([knobPref()], []),
  ).toBeUndefined();
  expect(unsupported.calls.layouts).toEqual([]);
  expect(unsupported.control.layoutBusy).toBe(false);

  const pending = deferred<KnobConfig>();
  const {control, resource, calls} = createHarness({
    setLayout: () => pending.promise,
  });
  const first = control.applyLayout(
    [knobPref({layerId: 1})],
    [knobPref({layerId: 0})],
  );
  expect(control.layoutBusy).toBe(true);
  resource.setError('existing');
  expect(
    await control.applyLayout(
      [knobPref({layerId: 0})],
      [knobPref({layerId: 1})],
    ),
  ).toBeUndefined();
  expect(calls.layouts).toHaveLength(1);
  expect(resource.error).toBe('existing');

  const reply = knobConfig({
    prefs: [knobPref({layerId: 1}), knobPref({layerId: 0})],
  });
  pending.resolve(reply);
  expect(await first).toEqual(reply);
  expect(control.layoutBusy).toBe(false);
  expect(resource.value).toEqual(reply);
  expect(resource.error).toBe('existing');
});

test('routes knob layout failures with the expected fallback', async () => {
  let failure: unknown = new Error('layout failed');
  const {control, resource} = createHarness({
    setLayout: async () => {
      throw failure;
    },
  });
  resource.setError('stale');

  expect(await control.applyLayout([knobPref()], [])).toBeUndefined();
  expect(resource.error).toBe('layout failed');
  expect(resource.value).toEqual(knobConfig());
  expect(control.layoutBusy).toBe(false);

  failure = new TypeError('unexpected');
  expect(await control.applyLayout([knobPref()], [])).toBeUndefined();
  expect(resource.error).toBe('Cannot update knob layout.');
});

test('clears prior errors on start and keeps errors raised during a knob layout success', async () => {
  const pending = deferred<KnobConfig>();
  const {control, resource} = createHarness({
    setLayout: () => pending.promise,
  });
  resource.setError('stale');
  const running = control.applyLayout([knobPref()], []);
  expect(resource.error).toBe('');

  resource.setError('concurrent');
  pending.resolve(knobConfig());
  expect(await running).toEqual(knobConfig());
  expect(resource.error).toBe('concurrent');
});

test('flushes queued knob pref writes before the structural layout write', async () => {
  const {control, prefUpdates, calls} = createHarness();
  prefUpdates.queue({layerId: 1, active: true, mode: 3});
  expect(calls.prefWrites).toEqual([]);
  expect(calls.layouts).toEqual([]);

  await control.applyLayout(
    [knobPref({layerId: 0})],
    [knobPref({layerId: 1, disabled: true})],
  );
  expect(calls.order).toEqual(['pref', 'layout']);
  expect(calls.prefWrites).toEqual([{layerId: 1, active: true, mode: 3}]);
  expect(calls.layouts).toEqual([{order: [0, 1], disabled: [1]}]);
});

test('runs the layout write exclusively through the pref queue', async () => {
  const pending = deferred<KnobConfig>();
  const {control, resource, prefUpdates, calls} = createHarness({
    setLayout: () => pending.promise,
  });
  const running = control.applyLayout(
    [knobPref({layerId: 1})],
    [knobPref({layerId: 0})],
  );
  expect(prefUpdates.busy).toBe(true);

  prefUpdates.queue({layerId: 0, active: true, ppr: 48});
  expect(resource.value?.prefs[0].ppr).toBe(48);
  pending.resolve(
    knobConfig({prefs: [knobPref({layerId: 1}), knobPref({layerId: 0})]}),
  );
  expect(await running).toBeUndefined();
  expect(control.layoutBusy).toBe(false);
  expect(resource.value?.prefs[0].ppr).toBe(48);
  expect(calls.layouts).toHaveLength(1);
  prefUpdates.invalidate();
});

test('resets busy state and drops stale results across knob resource stop and begin', async () => {
  const stale = deferred<KnobConfig>();
  let call = 0;
  const reply = knobConfig({
    prefs: [knobPref({layerId: 1}), knobPref({layerId: 0})],
  });
  const {control, resource, calls} = createHarness({
    setLayout: () => {
      call++;
      return call === 1 ? stale.promise : Promise.resolve(reply);
    },
  });
  const snapshots: boolean[] = [];
  control.subscribe(() => snapshots.push(control.layoutBusy));

  const oldRun = control.applyLayout(
    [knobPref({layerId: 1})],
    [knobPref({layerId: 0})],
  );
  expect(control.layoutBusy).toBe(true);
  resource.stop();
  resource.begin();
  expect(control.layoutBusy).toBe(false);

  stale.resolve(knobConfig());
  expect(await oldRun).toBeUndefined();
  expect(control.layoutBusy).toBe(false);
  expect(resource.value).toEqual(knobConfig());

  expect(
    await control.applyLayout(
      [knobPref({layerId: 1})],
      [knobPref({layerId: 0})],
    ),
  ).toEqual(reply);
  expect(resource.value).toEqual(reply);
  expect(calls.layouts).toHaveLength(2);
  expect(snapshots).toEqual([true, false, true, false]);
});
