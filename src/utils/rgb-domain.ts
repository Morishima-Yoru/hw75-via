import {isIntegerInRange, RGB_INDICATOR_LIMITS} from './zmkx-schema';
import type {
  RgbColor,
  RgbCommand,
  RgbEffect,
  RgbIndicator,
  RgbState,
} from './zmkx-types';

export const PICKER_CHANNEL_MAX = 255;

// The VIA ColorPicker uses a 0..255 scale while the Dynamic RGB protocol uses
// hue 0..359 and saturation 0..100.
export type PickerColor = {
  readonly hue: number;
  readonly sat: number;
};

export type ProtocolColor = {
  readonly hue: number;
  readonly saturation: number;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function toPickerColor(hue: number, saturation: number): PickerColor {
  const clampedHue = clamp(
    hue,
    RGB_INDICATOR_LIMITS.hue.min,
    RGB_INDICATOR_LIMITS.hue.max,
  );
  const clampedSaturation = clamp(
    saturation,
    RGB_INDICATOR_LIMITS.saturation.min,
    RGB_INDICATOR_LIMITS.saturation.max,
  );
  return {
    hue: Math.round(
      (clampedHue * PICKER_CHANNEL_MAX) / RGB_INDICATOR_LIMITS.hue.max,
    ),
    sat: Math.round(
      (clampedSaturation * PICKER_CHANNEL_MAX) /
        RGB_INDICATOR_LIMITS.saturation.max,
    ),
  };
}

export function fromPickerColor(
  hue255: number,
  sat255: number,
): ProtocolColor {
  const clampedHue = clamp(hue255, 0, PICKER_CHANNEL_MAX);
  const clampedSaturation = clamp(sat255, 0, PICKER_CHANNEL_MAX);
  return {
    hue: Math.round(
      (clampedHue * RGB_INDICATOR_LIMITS.hue.max) / PICKER_CHANNEL_MAX,
    ),
    saturation: Math.round(
      (clampedSaturation * RGB_INDICATOR_LIMITS.saturation.max) /
        PICKER_CHANNEL_MAX,
    ),
  };
}

export const RGB_EFFECT_IDS = {
  solid: 0,
  breathe: 1,
  spectrum: 2,
  swirl: 3,
} as const satisfies Record<string, RgbEffect>;

export type RgbEffectOption = {
  readonly value: RgbEffect;
  readonly label: string;
};

type RgbEffectSpec = RgbEffectOption & {
  readonly hueAdjustable: boolean;
  readonly brightnessAdjustable: boolean;
};

const RGB_EFFECT_SPECS: readonly RgbEffectSpec[] = [
  {
    value: RGB_EFFECT_IDS.solid,
    label: 'Solid',
    hueAdjustable: true,
    brightnessAdjustable: true,
  },
  {
    value: RGB_EFFECT_IDS.breathe,
    label: 'Breathe',
    hueAdjustable: true,
    brightnessAdjustable: false,
  },
  {
    value: RGB_EFFECT_IDS.spectrum,
    label: 'Spectrum',
    hueAdjustable: false,
    brightnessAdjustable: true,
  },
  {
    value: RGB_EFFECT_IDS.swirl,
    label: 'Swirl',
    hueAdjustable: false,
    brightnessAdjustable: true,
  },
];

export function rgbEffectOptions(): RgbEffectOption[] {
  return RGB_EFFECT_SPECS.map(({value, label}) => ({value, label}));
}

export type RgbEffectCapabilities = {
  readonly hueAdjustable: boolean;
  readonly brightnessAdjustable: boolean;
};

const DEFAULT_EFFECT_CAPABILITIES: RgbEffectCapabilities = {
  hueAdjustable: true,
  brightnessAdjustable: true,
};

export function rgbEffectCapabilities(
  effect: RgbEffect | undefined,
): RgbEffectCapabilities {
  const spec = RGB_EFFECT_SPECS.find((item) => item.value === effect);
  return spec
    ? {
        hueAdjustable: spec.hueAdjustable,
        brightnessAdjustable: spec.brightnessAdjustable,
      }
    : DEFAULT_EFFECT_CAPABILITIES;
}

export const RGB_COMMAND_IDS = {
  on: 1,
  off: 2,
  hueIncrease: 3,
  hueDecrease: 4,
  saturationIncrease: 5,
  saturationDecrease: 6,
  brightnessIncrease: 7,
  brightnessDecrease: 8,
  speedIncrease: 9,
  speedDecrease: 10,
  effectNext: 11,
  effectPrevious: 12,
} as const satisfies Record<string, RgbCommand>;

// The firmware stores animation speed as 1..5 and only exposes relative
// speed commands, not an absolute setter.
export const RGB_SPEED_LIMITS = {min: 1, max: 5, default: 3} as const;

export function clampRgbSpeed(value: number): number {
  if (!Number.isFinite(value)) return RGB_SPEED_LIMITS.default;
  return Math.min(
    RGB_SPEED_LIMITS.max,
    Math.max(RGB_SPEED_LIMITS.min, Math.round(value)),
  );
}

export function rgbSpeedCommands(from: number, to: number): RgbCommand[] {
  const start = clampRgbSpeed(from);
  const target = clampRgbSpeed(to);
  const command =
    target >= start
      ? RGB_COMMAND_IDS.speedIncrease
      : RGB_COMMAND_IDS.speedDecrease;
  return Array.from({length: Math.abs(target - start)}, () => command);
}

export const DEFAULT_RGB_COLOR: RgbColor = {h: 0, s: 0, b: 0};

export const RGB_COLOR_LIMITS = {
  h: RGB_INDICATOR_LIMITS.hue,
  s: RGB_INDICATOR_LIMITS.saturation,
  b: {min: 0, max: 100},
} as const;

export function isValidRgbColor(value: unknown): value is RgbColor {
  if (!value || typeof value !== 'object') return false;
  const color = value as Partial<RgbColor>;
  return (
    isIntegerInRange(color.h, RGB_COLOR_LIMITS.h) &&
    isIntegerInRange(color.s, RGB_COLOR_LIMITS.s) &&
    isIntegerInRange(color.b, RGB_COLOR_LIMITS.b)
  );
}

export type RgbStatePatch = {
  on?: boolean;
  color?: Partial<RgbColor>;
  effect?: RgbEffect;
};

export function applyRgbColorPatch(
  previous: RgbColor | undefined,
  patch: Partial<RgbColor>,
): RgbColor {
  const base = previous ?? DEFAULT_RGB_COLOR;
  return {
    h: patch.h ?? base.h,
    s: patch.s ?? base.s,
    b: patch.b ?? base.b,
  };
}

export function applyRgbStatePatch(
  previous: RgbState | undefined,
  patch: RgbStatePatch,
): RgbState {
  const base = previous ?? {on: false};
  const color =
    patch.color === undefined
      ? base.color
      : applyRgbColorPatch(base.color, patch.color);
  return {
    ...base,
    on: patch.on ?? base.on,
    ...(color !== undefined ? {color} : {}),
    ...(patch.effect !== undefined ? {effect: patch.effect} : {}),
  };
}

export function mergeRgbStatePatches(
  pending: RgbStatePatch | undefined,
  next: RgbStatePatch,
): RgbStatePatch {
  if (!pending) return next;
  const color =
    pending.color !== undefined || next.color !== undefined
      ? {...pending.color, ...next.color}
      : undefined;
  return {
    ...pending,
    ...next,
    ...(color !== undefined ? {color} : {}),
  };
}

export function applyRgbIndicatorPatch(
  previous: RgbIndicator | undefined,
  patch: RgbIndicator,
): RgbIndicator {
  return {...previous, ...patch};
}

export type RgbData = {
  state?: RgbState;
  indicator?: RgbIndicator;
};

export function withRgbState(
  data: RgbData | undefined,
  state: RgbState,
): RgbData {
  return {...(data ?? {}), state};
}

export function applyRgbStateToData(
  data: RgbData | undefined,
  patch: RgbStatePatch,
): RgbData {
  return withRgbState(data, applyRgbStatePatch(data?.state, patch));
}

export function withRgbIndicator(
  data: RgbData | undefined,
  indicator: RgbIndicator,
): RgbData {
  return {...(data ?? {}), indicator};
}

export function applyRgbIndicatorToData(
  data: RgbData | undefined,
  patch: RgbIndicator,
): RgbData {
  return {
    ...(data ?? {}),
    indicator: applyRgbIndicatorPatch(data?.indicator, patch),
  };
}

export type RgbIndicatorView = {
  readonly on: boolean;
  readonly brightness: number;
  readonly hue: number;
  readonly saturation: number;
  readonly effect: RgbEffect;
};

export function rgbIndicatorView(
  indicator: RgbIndicator | undefined,
): RgbIndicatorView {
  return {
    on: !!indicator?.enable,
    brightness:
      indicator?.brightness ?? RGB_INDICATOR_LIMITS.brightness.default,
    hue: indicator?.hue ?? RGB_INDICATOR_LIMITS.hue.default,
    saturation:
      indicator?.saturation ?? RGB_INDICATOR_LIMITS.saturation.default,
    effect: indicator?.effect ?? RGB_EFFECT_IDS.solid,
  };
}

export type RgbEditGates = {
  readonly stateReady: boolean;
  readonly enabled: boolean;
  readonly hue: boolean;
  readonly saturation: boolean;
  readonly brightness: boolean;
  readonly effect: boolean;
  readonly speed: boolean;
  readonly indicatorReady: boolean;
  readonly indicatorEnabled: boolean;
  readonly indicatorEffect: boolean;
  readonly indicatorColor: boolean;
  readonly indicatorBrightness: boolean;
};

export function rgbEditGates(
  state: RgbState | undefined,
  indicator: RgbIndicator | undefined,
): RgbEditGates {
  const stateReady = !!state;
  const enabled = !!state?.on;
  const {hueAdjustable, brightnessAdjustable} = rgbEffectCapabilities(
    state?.effect,
  );
  const hue = enabled && hueAdjustable;
  const indicatorEnabled = rgbIndicatorView(indicator).on;
  return {
    stateReady,
    enabled,
    hue,
    saturation: hue,
    brightness: enabled && brightnessAdjustable,
    effect: enabled,
    speed: enabled,
    indicatorReady: !!indicator,
    indicatorEnabled,
    indicatorEffect: indicatorEnabled,
    indicatorColor: indicatorEnabled,
    indicatorBrightness: indicatorEnabled,
  };
}

export type RgbFallbackRowId = 'hue' | 'saturation' | 'brightness' | 'effect';

type RgbFallbackGate = 'hue' | 'brightness' | 'effect';

export type RgbFallbackControl = {
  readonly id: RgbFallbackRowId;
  readonly decrease: RgbCommand;
  readonly increase: RgbCommand;
  readonly enabled: boolean;
};

type RgbFallbackSpec = {
  readonly id: RgbFallbackRowId;
  readonly gate: RgbFallbackGate;
  readonly decrease: RgbCommand;
  readonly increase: RgbCommand;
};

const RGB_FALLBACK_SPECS: readonly RgbFallbackSpec[] = [
  {
    id: 'hue',
    gate: 'hue',
    decrease: RGB_COMMAND_IDS.hueDecrease,
    increase: RGB_COMMAND_IDS.hueIncrease,
  },
  {
    id: 'saturation',
    gate: 'hue',
    decrease: RGB_COMMAND_IDS.saturationDecrease,
    increase: RGB_COMMAND_IDS.saturationIncrease,
  },
  {
    id: 'brightness',
    gate: 'brightness',
    decrease: RGB_COMMAND_IDS.brightnessDecrease,
    increase: RGB_COMMAND_IDS.brightnessIncrease,
  },
  {
    id: 'effect',
    gate: 'effect',
    decrease: RGB_COMMAND_IDS.effectPrevious,
    increase: RGB_COMMAND_IDS.effectNext,
  },
];

export function rgbFallbackControls(
  gates: Pick<RgbEditGates, RgbFallbackGate>,
): RgbFallbackControl[] {
  return RGB_FALLBACK_SPECS.map(({id, gate, decrease, increase}) => ({
    id,
    decrease,
    increase,
    enabled: gates[gate],
  }));
}
