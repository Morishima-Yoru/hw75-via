import {SCREEN_PAGES, type ScreenPage} from './zmkx-types';

export const KNOB_LIMITS = {
  layerNameMaxBytes: 31,
  icon: {min: 0xf101, max: 0xf1b4},
  ppr: {min: 8, max: 96, default: 24},
  torqueLimit: {min: 0, max: 3, step: 0.1, default: 0},
} as const;

export const RGB_INDICATOR_LIMITS = {
  brightness: {min: 0, max: 255, default: 0},
  hue: {min: 0, max: 359, default: 120},
  saturation: {min: 0, max: 100, default: 100},
} as const;

export const SCREEN_LIMITS = {
  longPressMs: {min: 200, max: 2000, step: 50, default: 500},
  heatHalfLifeMs: {min: 100, max: 2000, step: 50, default: 400},
  wpmWindowS: {min: 1, max: 10, step: 1, default: 5},
} as const;

export const VU_STYLE_MAX_BYTES = 160;

type IntRange = {
  readonly min: number;
  readonly max: number;
};

const textEncoder = new TextEncoder();

export type KnobLayerNameError = 'empty' | 'too-long';

export function knobLayerNameError(
  value: string,
  bytes: number,
): KnobLayerNameError | null {
  if (!value.trim()) return 'empty';
  if (bytes > KNOB_LIMITS.layerNameMaxBytes) return 'too-long';
  return null;
}

export function isIntegerInRange(
  value: unknown,
  range: IntRange,
): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= range.min &&
    value <= range.max
  );
}

function isFiniteInRange(value: unknown, range: IntRange): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= range.min &&
    value <= range.max
  );
}

export function isKnobIcon(value: unknown): value is number {
  return isIntegerInRange(value, KNOB_LIMITS.icon);
}

export function isValidKnobPpr(value: unknown): value is number {
  return isIntegerInRange(value, KNOB_LIMITS.ppr);
}

export function isValidKnobTorque(value: unknown): value is number {
  return isFiniteInRange(value, KNOB_LIMITS.torqueLimit);
}

export function isValidIndicatorBrightness(value: unknown): value is number {
  return isIntegerInRange(value, RGB_INDICATOR_LIMITS.brightness);
}

export function isValidIndicatorHue(value: unknown): value is number {
  return isIntegerInRange(value, RGB_INDICATOR_LIMITS.hue);
}

export function isValidIndicatorSaturation(value: unknown): value is number {
  return isIntegerInRange(value, RGB_INDICATOR_LIMITS.saturation);
}

function isScreenPage(value: unknown): value is ScreenPage {
  return (SCREEN_PAGES as readonly unknown[]).includes(value);
}

export function parseScreenPages(value: unknown): ScreenPage[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const pages: ScreenPage[] = [];
  const seen = new Set<number>();
  for (const page of value) {
    if (!isScreenPage(page) || seen.has(page)) return undefined;
    seen.add(page);
    pages.push(page);
  }
  return pages;
}

export function isScreenPageOrder(value: unknown): value is ScreenPage[] {
  const pages = parseScreenPages(value);
  return pages !== undefined && pages.length === SCREEN_PAGES.length;
}
