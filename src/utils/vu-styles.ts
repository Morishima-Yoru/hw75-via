import {VU_STYLE_MAX_BYTES} from './zmkx-protocol';

// Keep in sync with app/include/app/vu_style.h in hw75-zmk-config.
const OP = {
  RECT_FILL: 1,
  RECT_FRAME: 2,
  HEAT_FILL: 3,
  GHOST_BAND: 4,
  SEGMENTS: 5,
  PEAK_BAR: 6,
  CHEVRON_METER: 7,
} as const;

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

type Program = number[];

function rectFill(out: Program, x: number, y: number, w: number, h: number) {
  out.push(OP.RECT_FILL, x, y, w, h);
}

function rectFrame(out: Program, x: number, y: number, w: number, h: number) {
  out.push(OP.RECT_FRAME, x, y, w, h);
}

function heatFill(out: Program, x: number, y: number, w: number, h: number) {
  out.push(OP.HEAT_FILL, x, y, w, h);
}

function ghostBand(
  out: Program,
  x: number,
  y: number,
  w: number,
  h: number,
  pattern: number,
) {
  out.push(OP.GHOST_BAND, x, y, w, h, pattern);
}

function segments(
  out: Program,
  x: number,
  y: number,
  w: number,
  h: number,
  gap: number,
  count: number,
) {
  out.push(OP.SEGMENTS, x, y, w, h, gap, count);
}

function peakBar(
  out: Program,
  x: number,
  y: number,
  w: number,
  h: number,
  thickness: number,
) {
  out.push(OP.PEAK_BAR, x, y, w, h, thickness);
}

function chevronMeter(
  out: Program,
  x: number,
  y: number,
  dx: number,
  dy: number,
  offset10: number,
  width10: number,
  pattern: number,
) {
  out.push(OP.CHEVRON_METER, x, y, dx, dy, offset10, width10, pattern);
}

function addRuler(out: Program) {
  rectFill(out, 8, 0, 1, 98);
  for (let i = 0; i <= 10; i++) {
    const major = i === 0 || i === 5 || i === 10;
    let y: number;
    if (i === 0) y = 96;
    else if (i === 10) y = 0;
    else if (major) y = (10 - i) * 10 - 2;
    else y = (10 - i) * 10 - 1;
    rectFill(out, major ? 0 : 4, y, major ? 8 : 4, major ? 2 : 1);
  }
}

function buildClassic(): Program {
  const out: Program = [];
  addRuler(out);
  segments(out, 10, 0, 20, 8, 2, 10);
  peakBar(out, 10, 0, 20, 98, 2);
  return out;
}

function buildGhost(pattern: number): Program {
  const out: Program = [];
  addRuler(out);
  rectFrame(out, 10, 0, 20, 98);
  heatFill(out, 11, 1, 18, 96);
  ghostBand(out, 11, 1, 18, 96, pattern);
  return out;
}

function buildV2M(): Program {
  const out: Program = [];
  chevronMeter(out, 1, 49, 29, 48, 26, 60, VU_PATTERNS.CHECKER);
  return out;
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
  build: () => Program,
): VuStyle {
  const program = Uint8Array.from(build());
  if (program.length > VU_STYLE_MAX_BYTES) {
    throw new Error(`VU style ${key} is too large.`);
  }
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

export function findVuStyle(id: number | undefined) {
  return VU_STYLES.find((style) => style.id === id);
}
