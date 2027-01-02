import {expect, test} from 'bun:test';
import {
  applyKnobPrefPatch,
  applyKnobPrefUpdate,
  KNOB_MODE_IDS,
  KNOB_PREF_FIELD_IDS,
  KNOB_PREF_PATCH_FIELDS,
  knobDemoModeOptions,
  knobModeOptions,
  knobModeUi,
  knobPrefActivePatch,
  knobPrefEditPatch,
  mergeKnobPref,
  mergeKnobPrefUpdate,
  type KnobPrefEdit,
  packKnobLayout,
  splitKnobPrefs,
  updateKnobPref,
} from '../src/utils/knob-domain';
import {knobCodec} from '../src/utils/zmkx-knob-codec';
import type {KnobConfig, KnobPref} from '../src/utils/zmkx';

const existingPref: KnobPref = {
  layerId: 7,
  layerName: 'Media',
  icon: 0xf1ae,
  active: false,
  mode: 2,
  ppr: 24,
  torqueLimit: 0.5,
  disabled: true,
  keyUp: 0x06,
  keyDown: 0x07,
  kind: 1,
};

test('merges partial knob pref replies with name and icon fallbacks', () => {
  expect(mergeKnobPref(existingPref, {layerId: 7, active: true})).toEqual({
    ...existingPref,
    active: true,
  });
  expect(
    mergeKnobPref(existingPref, {
      layerId: 7,
      active: true,
      layerName: 'Gaming',
      mode: 5,
      icon: 0xf101,
    }),
  ).toEqual({
    ...existingPref,
    active: true,
    layerName: 'Gaming',
    mode: 5,
    icon: 0xf101,
  });
  expect(
    mergeKnobPref(existingPref, {
      layerId: 7,
      active: true,
      layerName: undefined,
      icon: undefined,
    }),
  ).toEqual({...existingPref, active: true});

  const bare: KnobPref = {layerId: 1, active: true};
  const merged = mergeKnobPref(bare, {layerId: 1, active: false});
  expect(merged).toEqual({layerId: 1, active: false});
  expect('layerName' in merged).toBe(false);
  expect('icon' in merged).toBe(false);
});

test('applies local knob pref patches only for provided fields', () => {
  expect(applyKnobPrefPatch(existingPref, {layerId: 7, active: true})).toEqual({
    ...existingPref,
    active: true,
  });
  expect(
    applyKnobPrefPatch(existingPref, {
      layerId: 7,
      active: true,
      layerName: 'Gaming',
      mode: 3,
      ppr: 48,
      torqueLimit: 1.25,
      keyUp: 0x10,
      keyDown: 0x11,
      icon: 0xf101,
    }),
  ).toEqual({
    ...existingPref,
    active: true,
    layerName: 'Gaming',
    mode: 3,
    ppr: 48,
    torqueLimit: 1.25,
    keyUp: 0x10,
    keyDown: 0x11,
    icon: 0xf101,
  });
});

test('updates only the matching knob prefs layer and preserves order', () => {
  const config: KnobConfig = {
    demo: false,
    mode: 2,
    prefs: [
      {layerId: 3, active: true, ppr: 24},
      {layerId: 1, active: false, ppr: 12, layerName: 'Media'},
      {layerId: 7, active: true, ppr: 48},
    ],
  };

  const updated = updateKnobPref(config, 1, (pref) =>
    applyKnobPrefPatch(pref, {layerId: 1, active: true, ppr: 36}),
  );
  expect(updated).toEqual({
    demo: false,
    mode: 2,
    prefs: [
      {layerId: 3, active: true, ppr: 24},
      {layerId: 1, active: true, ppr: 36, layerName: 'Media'},
      {layerId: 7, active: true, ppr: 48},
    ],
  });
  expect(updated?.prefs.map((pref) => pref.layerId)).toEqual([3, 1, 7]);
  expect(updated?.prefs[0]).toBe(config.prefs[0]);
  expect(updated?.prefs[2]).toBe(config.prefs[2]);

  const unchanged = updateKnobPref(config, 99, (pref) => pref);
  expect(unchanged).toEqual(config);
  expect(unchanged?.prefs.map((pref) => pref.layerId)).toEqual([3, 1, 7]);
  expect(unchanged?.prefs[0]).toBe(config.prefs[0]);
  expect(unchanged?.prefs[1]).toBe(config.prefs[1]);
  expect(unchanged?.prefs[2]).toBe(config.prefs[2]);

  expect(updateKnobPref(undefined, 1, (pref) => pref)).toBeUndefined();
});

test('applies knob patch and confirmed reply through domain container helpers', () => {
  const config: KnobConfig = {
    demo: false,
    mode: 2,
    prefs: [
      {layerId: 3, active: true, ppr: 24},
      {layerId: 1, active: false, ppr: 12, layerName: 'Media', icon: 0xf1ae},
    ],
  };

  const patched = applyKnobPrefUpdate(config, {
    layerId: 1,
    active: true,
    layerName: '',
  });
  expect(patched).toEqual({
    ...config,
    prefs: [
      config.prefs[0],
      {
        layerId: 1,
        active: true,
        ppr: 12,
        layerName: '',
        icon: 0xf1ae,
      },
    ],
  });

  const confirmed = mergeKnobPrefUpdate(patched, {
    layerId: 1,
    active: true,
    layerName: 'Renamed',
  });
  expect(confirmed).toEqual({
    ...config,
    prefs: [
      config.prefs[0],
      {
        layerId: 1,
        active: true,
        ppr: 12,
        layerName: 'Renamed',
        icon: 0xf1ae,
      },
    ],
  });
  expect(mergeKnobPrefUpdate(undefined, {layerId: 1, active: true})).toBeUndefined();
});

test('splits knob prefs by disabled and packs layout order', () => {
  const prefs: KnobPref[] = [
    {layerId: 2, active: true},
    {layerId: 0, active: true, disabled: true},
    {layerId: 1, active: true, disabled: false},
    {layerId: 4, active: true, disabled: true},
  ];
  const split = splitKnobPrefs(prefs);
  expect(split.enabled.map((pref) => pref.layerId)).toEqual([2, 1]);
  expect(split.disabled.map((pref) => pref.layerId)).toEqual([0, 4]);
  expect(packKnobLayout(split.enabled, split.disabled)).toEqual({
    order: [2, 1, 0, 4],
    disabled: [0, 4],
  });
  expect(packKnobLayout(prefs.slice(0, 1), [])).toEqual({
    order: [2],
    disabled: [],
  });
});

test('keeps codec request fields aligned with the shared enumeration', () => {
  expect(KNOB_PREF_PATCH_FIELDS).toEqual([
    'layerName',
    'active',
    'mode',
    'ppr',
    'torqueLimit',
    'keyUp',
    'keyDown',
    'icon',
  ]);
  expect(KNOB_PREF_FIELD_IDS).toEqual({
    layerId: 1,
    layerName: 2,
    active: 3,
    mode: 4,
    ppr: 5,
    torqueLimit: 6,
    disabled: 7,
    keyUp: 8,
    keyDown: 9,
    kind: 10,
    icon: 11,
  });
  expect([
    ...knobCodec.updatePrefRequest({
      layerId: 5,
      active: true,
      layerName: 'A',
      mode: 3,
      ppr: 24,
      torqueLimit: 1.5,
      keyUp: 0x06,
      keyDown: 0x0106,
      icon: 0xf1ae,
    }),
  ]).toEqual([
    29, 8, 9, 50, 25, 8, 5, 18, 1, 65, 24, 1, 32, 3, 40, 24, 53, 0, 0, 192, 63,
    64, 6, 72, 134, 2, 88, 174, 227, 3,
  ]);
});

const knobEditCases: readonly [
  string,
  Parameters<typeof knobPrefEditPatch>[1],
  keyof KnobPref,
][] = [
  ['layerName', {layerName: 'Gaming'}, 'layerName'],
  ['icon', {icon: 0xf101}, 'icon'],
  ['keyUp', {keyUp: 0x10}, 'keyUp'],
  ['keyDown', {keyDown: 0x11}, 'keyDown'],
  ['mode', {mode: 3}, 'mode'],
  ['ppr', {ppr: 48}, 'ppr'],
  ['torqueLimit', {torqueLimit: 1.25}, 'torqueLimit'],
];

test('knob edit intent patches activate the pref before applying edits', () => {
  for (const active of [false, true]) {
    const pref: KnobPref = {...existingPref, active};
    for (const [name, edit, field] of knobEditCases) {
      const patch = knobPrefEditPatch(pref, edit);
      expect(patch, `${name} active=${active}`).toEqual({
        layerId: pref.layerId,
        active: true,
        ...edit,
      });
      expect(Object.keys(patch).sort(), `${name} active=${active}`).toEqual(
        ['active', 'layerId', field].sort(),
      );
    }
  }
});

test('knob active intent patches set the requested customize state', () => {
  const pref: KnobPref = {...existingPref, active: false};
  const enable = knobPrefActivePatch(pref, true);
  expect(enable).toEqual({layerId: pref.layerId, active: true});
  expect(Object.keys(enable).sort()).toEqual(['active', 'layerId']);

  const enabledPref: KnobPref = {...existingPref, active: true};
  const disable = knobPrefActivePatch(enabledPref, false);
  expect(disable).toEqual({layerId: enabledPref.layerId, active: false});
  expect(Object.keys(disable).sort()).toEqual(['active', 'layerId']);
});

test('knob edit intent patches cannot be overridden by active in edit data', () => {
  const pref: KnobPref = {...existingPref, active: false};
  expect(knobPrefEditPatch(pref, {active: false} as KnobPrefEdit).active).toBe(
    true,
  );
});

test('knob edit intent patches apply cleanly to the local pref', () => {
  const pref: KnobPref = {...existingPref, active: false};
  const patch = knobPrefEditPatch(pref, {layerName: 'Gaming'});
  expect(applyKnobPrefPatch(pref, patch)).toEqual({
    ...pref,
    active: true,
    layerName: 'Gaming',
  });
});

test('knob edit intent patches preserve inactive prefs when firmware supports patching', () => {
  for (const active of [false, true]) {
    const pref: KnobPref = {...existingPref, active};
    for (const [name, edit, field] of knobEditCases) {
      const patch = knobPrefEditPatch(pref, edit, true);
      expect(patch, `${name} active=${active}`).toEqual({
        layerId: pref.layerId,
        active,
        ...edit,
      });
      expect(applyKnobPrefPatch(pref, patch).active, `${name}`).toBe(active);
      expect(Object.keys(patch).sort(), `${name}`).toEqual(
        ['active', 'layerId', field].sort(),
      );
    }
  }
});

test('derives knob editor mode options from capabilities', () => {
  expect(knobModeOptions(() => false)).toEqual([
    {value: KNOB_MODE_IDS.disable, label: 'Disable'},
    {value: KNOB_MODE_IDS.inertia, label: 'Inertia'},
    {value: KNOB_MODE_IDS.encoder, label: 'Encoder'},
  ]);
  expect(knobModeOptions((feature) => feature === 'knobSpringReport')).toEqual([
    {value: 0, label: 'Disable'},
    {value: 1, label: 'Inertia'},
    {value: 2, label: 'Encoder'},
    {value: 3, label: 'Spring'},
  ]);
  expect(knobModeOptions((feature) => feature === 'knobProfileSwitch')).toEqual(
    [
      {value: 0, label: 'Disable'},
      {value: 1, label: 'Inertia'},
      {value: 2, label: 'Encoder'},
      {value: 7, label: 'Switch'},
    ],
  );
  expect(knobModeOptions(() => true)).toEqual([
    {value: 0, label: 'Disable'},
    {value: 1, label: 'Inertia'},
    {value: 2, label: 'Encoder'},
    {value: 3, label: 'Spring'},
    {value: 7, label: 'Switch'},
  ]);
});

test('derives demo mode options from capabilities and keeps spring', () => {
  const withoutSwitch = knobDemoModeOptions(() => false);
  expect(withoutSwitch).toEqual([
    {value: 1, label: 'Inertia'},
    {value: 2, label: 'Encoder'},
    {value: 3, label: 'Spring'},
    {value: 4, label: 'Damped'},
    {value: 5, label: 'Spin'},
    {value: 6, label: 'Ratchet'},
  ]);
  expect(
    knobDemoModeOptions((feature) => feature === 'knobProfileSwitch'),
  ).toEqual([...withoutSwitch, {value: 7, label: 'Switch'}]);
  expect(
    knobDemoModeOptions((feature) => feature === 'knobSpringReport'),
  ).toEqual(withoutSwitch);
  expect(KNOB_MODE_IDS).toEqual({
    disable: 0,
    inertia: 1,
    encoder: 2,
    spring: 3,
    damped: 4,
    spin: 5,
    ratchet: 6,
    switch: 7,
  });
});

test('derives knob mode editor visibility from mode ids', () => {
  expect(knobModeUi(undefined)).toEqual({
    mode: 0,
    showSteps: true,
    showTorque: false,
  });
  expect(knobModeUi(KNOB_MODE_IDS.disable)).toEqual({
    mode: 0,
    showSteps: true,
    showTorque: false,
  });
  expect(knobModeUi(KNOB_MODE_IDS.encoder)).toEqual({
    mode: 2,
    showSteps: true,
    showTorque: true,
  });
  expect(knobModeUi(KNOB_MODE_IDS.spring)).toEqual({
    mode: 3,
    showSteps: false,
    showTorque: true,
  });
  expect(knobModeUi(KNOB_MODE_IDS.switch)).toEqual({
    mode: 7,
    showSteps: false,
    showTorque: true,
  });
});
