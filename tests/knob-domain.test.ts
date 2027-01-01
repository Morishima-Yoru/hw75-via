import {expect, test} from 'bun:test';
import {
  applyKnobPrefPatch,
  KNOB_MODE_IDS,
  KNOB_PREF_FIELD_IDS,
  KNOB_PREF_PATCH_FIELDS,
  knobDemoModeOptions,
  knobModeOptions,
  knobModeUi,
  mergeKnobPref,
  packKnobLayout,
  splitKnobPrefs,
} from '../src/utils/knob-domain';
import {knobCodec} from '../src/utils/zmkx-knob-codec';
import type {KnobPref} from '../src/utils/zmkx';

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
