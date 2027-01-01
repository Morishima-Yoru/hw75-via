import {expect, test} from 'bun:test';
import {
  checkKnobLayerName,
  formatKnobKeycode,
  knobKeybindPatch,
} from '../src/utils/knob-keycode-format';
import type {KnobPref} from '../src/utils/zmkx';

test('formats unassigned, named and fallback hex knob keycodes', () => {
  const byteToKey = {0x04: 'KC_A'};
  expect(formatKnobKeycode(undefined, {}, byteToKey, 'Unassigned')).toBe(
    'Unassigned',
  );
  expect(formatKnobKeycode(0, {}, byteToKey, 'Unassigned')).toBe('Unassigned');
  expect(formatKnobKeycode(0x04, {}, byteToKey, 'Unassigned')).toBe('KC_A');
  expect(formatKnobKeycode(0x1fff, {}, {}, 'Unassigned')).toBe('0x1FFF');
});

test('maps firmware mouse keycodes to readable mouse names', () => {
  const names: Array<[number, string]> = [
    [0xcd, 'Mouse ↑'],
    [0xce, 'Mouse ↓'],
    [0xcf, 'Mouse ←'],
    [0xd0, 'Mouse →'],
    [0xd1, 'Mouse Btn1'],
    [0xd8, 'Mouse Btn8'],
    [0xd9, 'Mouse Wh ↑'],
    [0xda, 'Mouse Wh ↓'],
    [0xf0, 'Mouse ↑'],
    [0xf4, 'Mouse Btn1'],
    [0xf8, 'Mouse Btn5'],
    [0xf9, 'Mouse Wh ↑'],
    [0xfa, 'Mouse Wh ↓'],
  ];
  for (const [code, expected] of names) {
    expect(formatKnobKeycode(code, {}, {}, 'Unassigned')).toBe(expected);
  }
});

test('prefers readable mouse names for KC_MS names but keeps other names', () => {
  expect(formatKnobKeycode(0xd0, {}, {0xd0: 'KC_MS_RIGHT'}, 'Unassigned')).toBe(
    'Mouse →',
  );
  expect(formatKnobKeycode(0xd1, {}, {0xd1: 'KC_B'}, 'Unassigned')).toBe(
    'KC_B',
  );
});

const fullPref: KnobPref = {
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

test('builds immediate keybind patches for accepted keyUp and keyDown picks', () => {
  const up = knobKeybindPatch(fullPref, 'keyUp', 0x10);
  expect(up).toEqual({
    ok: true,
    patch: {layerId: 7, active: true, keyUp: 0x10},
    immediate: true,
  });
  if (up.ok) {
    expect(Object.keys(up.patch).sort()).toEqual(
      ['active', 'keyUp', 'layerId'].sort(),
    );
  }

  const down = knobKeybindPatch(fullPref, 'keyDown', 0x11);
  expect(down).toEqual({
    ok: true,
    patch: {layerId: 7, active: true, keyDown: 0x11},
    immediate: true,
  });
  if (down.ok) {
    expect(Object.keys(down.patch).sort()).toEqual(
      ['active', 'keyDown', 'layerId'].sort(),
    );
  }
});

test('accepts keyboard, modifier, consumer and mouse keycodes for keybinds', () => {
  const codes = [0x00, 0x04, 0x7f, 0xa4, 0xa5, 0xbe, 0xcd, 0xe0, 0xe7, 0xf4];
  for (const code of codes) {
    const result = knobKeybindPatch(fullPref, 'keyUp', code);
    expect(result, `code 0x${code.toString(16)}`).toEqual({
      ok: true,
      patch: {layerId: 7, active: true, keyUp: code},
      immediate: true,
    });
  }
});

test('rejects unsupported keycodes without producing a patch', () => {
  for (const code of [-1, 0x01, 0xa7, 0xbf, 0xff, 0x1fff, 1.5]) {
    expect(knobKeybindPatch(fullPref, 'keyDown', code)).toEqual({
      ok: false,
      reason: 'unsupportedKeycode',
    });
  }
});

test('falls back to an unknown-layer pref when given only a layer id', () => {
  expect(knobKeybindPatch(9, 'keyUp', 0x06)).toEqual({
    ok: true,
    patch: {layerId: 9, active: true, keyUp: 0x06},
    immediate: true,
  });
  expect(knobKeybindPatch(9, 'keyDown', 0xcd)).toEqual({
    ok: true,
    patch: {layerId: 9, active: true, keyDown: 0xcd},
    immediate: true,
  });
  expect(knobKeybindPatch(9, 'keyDown', 0x01)).toEqual({
    ok: false,
    reason: 'unsupportedKeycode',
  });
});

test('validates trimmed knob layer name byte length', () => {
  expect(checkKnobLayerName('')).toEqual({name: '', bytes: 0, error: 'empty'});
  expect(checkKnobLayerName('   ')).toEqual({
    name: '',
    bytes: 0,
    error: 'empty',
  });
  expect(checkKnobLayerName('  Foo  ')).toEqual({
    name: 'Foo',
    bytes: 3,
    error: null,
  });
  expect(checkKnobLayerName('a'.repeat(31))).toEqual({
    name: 'a'.repeat(31),
    bytes: 31,
    error: null,
  });
  expect(checkKnobLayerName('a'.repeat(32)).error).toBe('too-long');
  expect(checkKnobLayerName('鍵'.repeat(10) + 'a')).toMatchObject({
    bytes: 31,
    error: null,
  });
  expect(checkKnobLayerName('鍵'.repeat(11))).toMatchObject({
    bytes: 33,
    error: 'too-long',
  });
});
