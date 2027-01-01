import {expect, test} from 'bun:test';
import {
  VU_STYLES,
  encodeVuProgram,
  findVuStyle,
  readVuProgram,
  validateVuProgram,
  type VuOp,
} from '../src/utils/vu-styles';
import {VU_STYLE_MAX_BYTES} from '../src/utils/zmkx-schema';

function styleByKey(key: string) {
  const style = VU_STYLES.find((candidate) => candidate.key === key);
  if (!style) throw new Error(`Missing VU style ${key}.`);
  return style;
}

test('readVuProgram decodes every built style into typed ops', () => {
  for (const style of VU_STYLES) {
    const ops = readVuProgram(style.program);
    expect(ops.length).toBeGreaterThan(0);
    expect(encodeVuProgram(ops)).toEqual(style.program);
  }
  expect(readVuProgram(styleByKey('v2m').program)).toEqual([
    {op: 'CHEVRON_METER', operands: [1, 49, 29, 48, 26, 60, 2]},
  ]);
  expect(readVuProgram(styleByKey('m2').program).at(-1)).toEqual({
    op: 'GHOST_BAND',
    operands: [11, 1, 18, 96, 0],
  });
});

test('decoded ops preserve the intent of the built styles', () => {
  const classic = readVuProgram(styleByKey('classic').program);
  expect(classic[0]).toEqual({
    op: 'RECT_FILL',
    operands: [8, 0, 1, 98],
  });
  // Axis plus 11 ruler ticks.
  expect(classic.slice(0, 12).every((op) => op.op === 'RECT_FILL')).toBe(true);
  expect(classic.slice(-2)).toEqual([
    {op: 'SEGMENTS', operands: [10, 0, 20, 8, 2, 10]},
    {op: 'PEAK_BAR', operands: [10, 0, 20, 98, 2]},
  ]);

  for (const [key, pattern] of [
    ['m2', 0],
    ['m1', 1],
    ['checker', 2],
  ] as const) {
    const ops = readVuProgram(styleByKey(key).program);
    expect(ops.slice(0, 12).every((op) => op.op === 'RECT_FILL')).toBe(true);
    expect(ops.slice(-3)).toEqual([
      {op: 'RECT_FRAME', operands: [10, 0, 20, 98]},
      {op: 'HEAT_FILL', operands: [11, 1, 18, 96]},
      {op: 'GHOST_BAND', operands: [11, 1, 18, 96, pattern]},
    ]);
  }

  expect(readVuProgram(styleByKey('v2m').program)).toEqual([
    {op: 'CHEVRON_METER', operands: [1, 49, 29, 48, 26, 60, 2]},
  ]);
});

test('findVuStyle resolves ids and falls back to the classic style', () => {
  expect(findVuStyle(2)?.key).toBe('m2');
  expect(findVuStyle(999)).toBeUndefined();
  expect(findVuStyle(undefined)).toBeUndefined();
  expect(findVuStyle(undefined, true).key).toBe('classic');
  expect(findVuStyle(999, true).key).toBe('classic');
  expect(findVuStyle(5, true).key).toBe('v2m');
});

test('validateVuProgram accepts every built style', () => {
  for (const style of VU_STYLES) {
    expect(() => validateVuProgram(style.program)).not.toThrow();
    expect(validateVuProgram(style.program)).toEqual(
      readVuProgram(style.program),
    );
  }
});

test('validateVuProgram rejects unknown opcodes', () => {
  expect(() => validateVuProgram(Uint8Array.of(99))).toThrow(
    'Unknown VU opcode 99 at byte 0.',
  );
  expect(() =>
    validateVuProgram(Uint8Array.of(...styleByKey('v2m').program, 99)),
  ).toThrow('Unknown VU opcode 99 at byte 8.');
});

test('validateVuProgram rejects truncated operands', () => {
  expect(() => validateVuProgram(Uint8Array.of(1, 8, 0))).toThrow(
    'Truncated VU op RECT_FILL at byte 0: expected 4 operands, got 2.',
  );
  expect(() =>
    validateVuProgram(Uint8Array.of(...styleByKey('classic').program, 7, 1)),
  ).toThrow(
    'Truncated VU op CHEVRON_METER at byte 73: expected 7 operands, got 1.',
  );
});

test('validateVuProgram rejects trailing garbage after a valid program', () => {
  const classic = styleByKey('classic').program;
  expect(() => validateVuProgram(Uint8Array.of(...classic, 4, 11, 1))).toThrow(
    'Truncated VU op GHOST_BAND at byte 73: expected 5 operands, got 2.',
  );
});

test('encodeVuProgram and readVuProgram round-trip every op', () => {
  const ops: VuOp[] = [
    {op: 'RECT_FILL', operands: [8, 0, 1, 98]},
    {op: 'RECT_FRAME', operands: [10, 0, 20, 98]},
    {op: 'HEAT_FILL', operands: [11, 1, 18, 96]},
    {op: 'GHOST_BAND', operands: [11, 1, 18, 96, 6]},
    {op: 'SEGMENTS', operands: [10, 0, 20, 8, 2, 10]},
    {op: 'PEAK_BAR', operands: [10, 0, 20, 98, 2]},
    {op: 'CHEVRON_METER', operands: [1, 49, 29, 48, 26, 60, 2]},
  ];
  const bytes = encodeVuProgram(ops);

  expect([...bytes]).toEqual([
    1, 8, 0, 1, 98, 2, 10, 0, 20, 98, 3, 11, 1, 18, 96, 4, 11, 1, 18, 96, 6, 5,
    10, 0, 20, 8, 2, 10, 6, 10, 0, 20, 98, 2, 7, 1, 49, 29, 48, 26, 60, 2,
  ]);
  expect(readVuProgram(bytes)).toEqual(ops);
  expect(validateVuProgram(bytes)).toEqual(ops);
});

test('encodeVuProgram rejects malformed ops', () => {
  expect(() =>
    encodeVuProgram([{op: 'RECT_FILL', operands: [1, 2, 3]}]),
  ).toThrow('VU op RECT_FILL expects 4 operands, got 3.');
  expect(() =>
    encodeVuProgram([{op: 'RECT_FILL', operands: [1, 2, 3, 256]}]),
  ).toThrow('VU op RECT_FILL operand h must be an integer from 0 to 255.');
  expect(() =>
    encodeVuProgram([{op: 'UNKNOWN' as VuOp['op'], operands: []}]),
  ).toThrow('Unknown VU op: UNKNOWN.');
});

test('built classic, m2 and v2m programs match the wire bytes', () => {
  expect([...styleByKey('classic').program]).toEqual([
    1, 8, 0, 1, 98, 1, 0, 96, 8, 2, 1, 4, 89, 4, 1, 1, 4, 79, 4, 1, 1, 4, 69, 4,
    1, 1, 4, 59, 4, 1, 1, 0, 48, 8, 2, 1, 4, 39, 4, 1, 1, 4, 29, 4, 1, 1, 4, 19,
    4, 1, 1, 4, 9, 4, 1, 1, 0, 0, 8, 2, 5, 10, 0, 20, 8, 2, 10, 6, 10, 0, 20,
    98, 2,
  ]);
  expect([...styleByKey('m2').program]).toEqual([
    1, 8, 0, 1, 98, 1, 0, 96, 8, 2, 1, 4, 89, 4, 1, 1, 4, 79, 4, 1, 1, 4, 69, 4,
    1, 1, 4, 59, 4, 1, 1, 0, 48, 8, 2, 1, 4, 39, 4, 1, 1, 4, 29, 4, 1, 1, 4, 19,
    4, 1, 1, 4, 9, 4, 1, 1, 0, 0, 8, 2, 2, 10, 0, 20, 98, 3, 11, 1, 18, 96, 4,
    11, 1, 18, 96, 0,
  ]);
  expect([...styleByKey('v2m').program]).toEqual([7, 1, 49, 29, 48, 26, 60, 2]);
});

test('validateVuProgram rejects empty and oversized programs', () => {
  expect(() => validateVuProgram(new Uint8Array())).toThrow(
    'VU program is empty.',
  );
  const oversized = encodeVuProgram(
    Array.from({length: 33}, () => ({
      op: 'RECT_FILL' as const,
      operands: [8, 0, 1, 98],
    })),
  );
  expect(oversized.length).toBeGreaterThan(VU_STYLE_MAX_BYTES);
  expect(() => validateVuProgram(oversized)).toThrow(
    `VU program is too large: ${oversized.length} bytes exceeds ${VU_STYLE_MAX_BYTES}.`,
  );
});
