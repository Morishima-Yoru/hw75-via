import {expect, test} from 'bun:test';
import {
  commitKnobPicker,
  knobPickerKeycode,
  resolveKnobPickerPref,
  resolveKnobSelection,
  type KnobPickerTarget,
} from '../src/utils/knob-picker';
import type {KnobPref} from '../src/utils/zmkx';

const prefs: readonly KnobPref[] = [
  {layerId: 0, layerName: 'Base', active: true, keyUp: 0x04, keyDown: 0x05},
  {layerId: 2, layerName: 'Media', active: false, keyUp: 0x06, keyDown: 0x07},
  {layerId: 5, layerName: 'Bare', active: false},
];

test('selects the exact pref row and falls back to the first pref', () => {
  expect(resolveKnobSelection(prefs, 2)?.layerId).toBe(2);
  expect(resolveKnobSelection(prefs, 5)?.layerId).toBe(5);
  expect(resolveKnobSelection(prefs, 9)?.layerId).toBe(0);
  expect(resolveKnobSelection([], 0)).toBeUndefined();
});

test('resolves picker targets to an exact-layer pref without fallback', () => {
  expect(resolveKnobPickerPref(prefs, {layerId: 2, field: 'keyUp'})).toBe(
    prefs[1],
  );
  expect(
    resolveKnobPickerPref(prefs, {layerId: 9, field: 'keyUp'}),
  ).toBeUndefined();
  expect(resolveKnobPickerPref([], {layerId: 0, field: 'keyDown'})).toBe(
    undefined,
  );
});

test('reads the selected field keycode only from the exact-layer pref', () => {
  expect(knobPickerKeycode(prefs, {layerId: 2, field: 'keyUp'})).toBe(0x06);
  expect(knobPickerKeycode(prefs, {layerId: 2, field: 'keyDown'})).toBe(0x07);
  expect(knobPickerKeycode(prefs, {layerId: 5, field: 'keyUp'})).toBe(
    undefined,
  );
  expect(knobPickerKeycode(prefs, {layerId: 9, field: 'keyDown'})).toBe(
    undefined,
  );
});

test('commits keybind picks for keyUp and keyDown against the exact layer', () => {
  const up = commitKnobPicker(prefs, {layerId: 2, field: 'keyUp'}, 0x10);
  expect(up).toEqual({
    ok: true,
    patch: {layerId: 2, active: true, keyUp: 0x10},
    immediate: true,
  });
  if (up.ok) {
    expect(Object.keys(up.patch).sort()).toEqual(
      ['active', 'keyUp', 'layerId'].sort(),
    );
  }

  const down = commitKnobPicker(prefs, {layerId: 2, field: 'keyDown'}, 0x11);
  expect(down).toEqual({
    ok: true,
    patch: {layerId: 2, active: true, keyDown: 0x11},
    immediate: true,
  });
  if (down.ok) {
    expect(Object.keys(down.patch).sort()).toEqual(
      ['active', 'keyDown', 'layerId'].sort(),
    );
  }
});

test('commits keybind picks without activating when preserving is supported', () => {
  expect(
    commitKnobPicker(prefs, {layerId: 2, field: 'keyUp'}, 0x10, true),
  ).toEqual({
    ok: true,
    patch: {layerId: 2, active: false, keyUp: 0x10},
    immediate: true,
  });
});

test('refuses unsupported keycodes for an existing layer', () => {
  expect(commitKnobPicker(prefs, {layerId: 2, field: 'keyUp'}, 0x01)).toEqual({
    ok: false,
    reason: 'unsupportedKeycode',
  });
});

test('refuses a missing layer before validating the keycode and writes nothing', () => {
  for (const code of [0x06, 0x01]) {
    const result = commitKnobPicker(prefs, {layerId: 9, field: 'keyUp'}, code);
    expect(result).toEqual({ok: false, reason: 'missingLayer'});
    expect('patch' in result).toBe(false);
    expect('immediate' in result).toBe(false);
  }
  const target: KnobPickerTarget = {layerId: 9, field: 'keyDown'};
  expect(commitKnobPicker([], target, 0x06)).toEqual({
    ok: false,
    reason: 'missingLayer',
  });
});
