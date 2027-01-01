import {VU_STYLE_MAX_BYTES} from './zmkx-schema';

export const VU_PATTERNS = {
  DIAG3: 0,
  HORIZ: 1,
  CHECKER: 2,
  VERT: 3,
  DOTS: 4,
  DOTS3: 5,
  DIAG3_ALT: 6,
  HORIZ3: 7,
} as const;

// Keep in sync with app/include/app/vu_style.h in hw75-zmk-config.
const VU_OP_SPECS = {
  RECT_FILL: {code: 1, operands: ['x', 'y', 'w', 'h']},
  RECT_FRAME: {code: 2, operands: ['x', 'y', 'w', 'h']},
  HEAT_FILL: {code: 3, operands: ['x', 'y', 'w', 'h']},
  GHOST_BAND: {code: 4, operands: ['x', 'y', 'w', 'h', 'pattern']},
  SEGMENTS: {code: 5, operands: ['x', 'y', 'w', 'h', 'gap', 'count']},
  PEAK_BAR: {code: 6, operands: ['x', 'y', 'w', 'h', 'thickness']},
  CHEVRON_METER: {
    code: 7,
    operands: ['x', 'y', 'dx', 'dy', 'offset10', 'width10', 'pattern'],
  },
} as const;

export type VuOpName = keyof typeof VU_OP_SPECS;

export type VuOp = {
  op: VuOpName;
  operands: readonly number[];
};

const VU_OP_NAMES = Object.keys(VU_OP_SPECS) as VuOpName[];
const VU_OP_BY_CODE = new Map<number, VuOpName>(
  VU_OP_NAMES.map((name) => [VU_OP_SPECS[name].code, name] as const),
);

export function encodeVuProgram(ops: readonly VuOp[]): Uint8Array {
  if (!ops.length) {
    throw new Error('VU program is empty.');
  }
  const bytes: number[] = [];
  for (const op of ops) {
    const spec = VU_OP_SPECS[op.op];
    if (!spec) {
      throw new Error(`Unknown VU op: ${String(op.op)}.`);
    }
    if (op.operands.length !== spec.operands.length) {
      throw new Error(
        `VU op ${op.op} expects ${spec.operands.length} operands, got ${op.operands.length}.`,
      );
    }
    bytes.push(spec.code);
    op.operands.forEach((value, index) => {
      if (!Number.isInteger(value) || value < 0 || value > 0xff) {
        throw new Error(
          `VU op ${op.op} operand ${spec.operands[index]} must be an integer from 0 to 255.`,
        );
      }
      bytes.push(value);
    });
  }
  return Uint8Array.from(bytes);
}

export function readVuProgram(bytes: Uint8Array): VuOp[] {
  if (!bytes.length) {
    throw new Error('VU program is empty.');
  }
  const ops: VuOp[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    const code = bytes[offset];
    const name = VU_OP_BY_CODE.get(code);
    if (!name) {
      throw new Error(`Unknown VU opcode ${code} at byte ${offset}.`);
    }
    const spec = VU_OP_SPECS[name];
    const available = bytes.length - offset - 1;
    if (available < spec.operands.length) {
      throw new Error(
        `Truncated VU op ${name} at byte ${offset}: expected ${spec.operands.length} operands, got ${available}.`,
      );
    }
    ops.push({
      op: name,
      operands: Array.from(
        bytes.subarray(offset + 1, offset + 1 + spec.operands.length),
      ),
    });
    offset += 1 + spec.operands.length;
  }
  return ops;
}

export function validateVuProgram(bytes: Uint8Array): VuOp[] {
  if (!bytes.length) {
    throw new Error('VU program is empty.');
  }
  if (bytes.length > VU_STYLE_MAX_BYTES) {
    throw new Error(
      `VU program is too large: ${bytes.length} bytes exceeds ${VU_STYLE_MAX_BYTES}.`,
    );
  }
  return readVuProgram(bytes);
}

function rectFill(x: number, y: number, w: number, h: number): VuOp {
  return {op: 'RECT_FILL', operands: [x, y, w, h]};
}

function rectFrame(x: number, y: number, w: number, h: number): VuOp {
  return {op: 'RECT_FRAME', operands: [x, y, w, h]};
}

function heatFill(x: number, y: number, w: number, h: number): VuOp {
  return {op: 'HEAT_FILL', operands: [x, y, w, h]};
}

function ghostBand(
  x: number,
  y: number,
  w: number,
  h: number,
  pattern: number,
): VuOp {
  return {op: 'GHOST_BAND', operands: [x, y, w, h, pattern]};
}

function segments(
  x: number,
  y: number,
  w: number,
  h: number,
  gap: number,
  count: number,
): VuOp {
  return {op: 'SEGMENTS', operands: [x, y, w, h, gap, count]};
}

function peakBar(
  x: number,
  y: number,
  w: number,
  h: number,
  thickness: number,
): VuOp {
  return {op: 'PEAK_BAR', operands: [x, y, w, h, thickness]};
}

function chevronMeter(
  x: number,
  y: number,
  dx: number,
  dy: number,
  offset10: number,
  width10: number,
  pattern: number,
): VuOp {
  return {
    op: 'CHEVRON_METER',
    operands: [x, y, dx, dy, offset10, width10, pattern],
  };
}

function addRuler(): VuOp[] {
  const out: VuOp[] = [rectFill(8, 0, 1, 98)];
  for (let i = 0; i <= 10; i++) {
    const major = i === 0 || i === 5 || i === 10;
    let y: number;
    if (i === 0) y = 96;
    else if (i === 10) y = 0;
    else if (major) y = (10 - i) * 10 - 2;
    else y = (10 - i) * 10 - 1;
    out.push(rectFill(major ? 0 : 4, y, major ? 8 : 4, major ? 2 : 1));
  }
  return out;
}

function buildClassic(): VuOp[] {
  return [
    ...addRuler(),
    segments(10, 0, 20, 8, 2, 10),
    peakBar(10, 0, 20, 98, 2),
  ];
}

function buildGhost(pattern: number): VuOp[] {
  return [
    ...addRuler(),
    rectFrame(10, 0, 20, 98),
    heatFill(11, 1, 18, 96),
    ghostBand(11, 1, 18, 96, pattern),
  ];
}

function buildV2M(): VuOp[] {
  return [chevronMeter(1, 49, 29, 48, 26, 60, VU_PATTERNS.CHECKER)];
}

export type VuStyle = {
  id: number;
  key: string;
  name: string;
  description: string;
  program: Uint8Array;
};

function style(
  id: number,
  key: string,
  name: string,
  description: string,
  build: () => VuOp[],
): VuStyle {
  const program = encodeVuProgram(build());
  if (program.length > VU_STYLE_MAX_BYTES) {
    throw new Error(`VU style ${key} is too large.`);
  }
  validateVuProgram(program);
  return {id, key, name, description, program};
}

export const VU_STYLES: readonly VuStyle[] = [
  style(
    1,
    'classic',
    'Classic segments',
    '10 segments with ruler and peak line (built-in fallback).',
    buildClassic,
  ),
  style(
    2,
    'm2',
    'M2 Diagonal ghost',
    'Solid level with 45° diagonal hatch ghost up to the peak.',
    () => buildGhost(VU_PATTERNS.DIAG3),
  ),
  style(
    3,
    'm1',
    'M1 Stripe ghost',
    'Solid level with horizontal stripe ghost up to the peak.',
    () => buildGhost(VU_PATTERNS.HORIZ),
  ),
  style(
    4,
    'checker',
    'Checker ghost',
    'Solid level with checkerboard ghost up to the peak.',
    () => buildGhost(VU_PATTERNS.CHECKER),
  ),
  style(
    5,
    'v2m',
    'V2M Chevron meter',
    'Chevron frame with a 6px inner meter band: solid level, checker ghost to peak, and peak marker.',
    buildV2M,
  ),
];

export function findVuStyle(id: number | undefined): VuStyle | undefined;
export function findVuStyle(id: number | undefined, fallback: true): VuStyle;
export function findVuStyle(
  id: number | undefined,
  fallback = false,
): VuStyle | undefined {
  return (
    VU_STYLES.find((style) => style.id === id) ??
    (fallback ? VU_STYLES[0] : undefined)
  );
}
