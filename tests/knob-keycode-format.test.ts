import {expect, test} from 'bun:test';
import {
  checkKnobLayerName,
  formatKnobKeycode,
} from '../src/utils/knob-keycode-format';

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
