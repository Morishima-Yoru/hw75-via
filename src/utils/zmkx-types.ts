import type {DynamicFeature} from './zmkx-features';

export type {DynamicFeature};

export const KNOB_MODES = [0, 1, 2, 3, 4, 5, 6, 7] as const;
export type KnobMode = (typeof KNOB_MODES)[number];
export const KNOB_FUNCTION_KINDS = [0, 1] as const;
export type KnobFunctionKind = (typeof KNOB_FUNCTION_KINDS)[number];
export const RGB_EFFECTS = [0, 1, 2, 3] as const;
export type RgbEffect = (typeof RGB_EFFECTS)[number];
export const RGB_COMMANDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
export type RgbCommand = (typeof RGB_COMMANDS)[number];
export const CONTROL_MODES = [0, 1, 2] as const;
export type ControlMode = (typeof CONTROL_MODES)[number];
export const SCREEN_PAGES = [0, 1, 2] as const;
export type ScreenPage = (typeof SCREEN_PAGES)[number];
export const SCREEN_LANGUAGES = [0, 1, 2] as const;
export type ScreenLanguage = (typeof SCREEN_LANGUAGES)[number];

export type DynamicVersion = {
  zephyr: string;
  zmk: string;
  app: string;
};

export type DynamicInfo = DynamicVersion & {
  features: readonly DynamicFeature[];
  rawFeatures: readonly number[];
};

export type MotorState = {
  timestamp: number;
  controlMode: ControlMode;
  currentAngle: number;
  currentVelocity: number;
  targetAngle: number;
  targetVelocity: number;
  targetVoltage: number;
};

type KnobPrefFieldValues = {
  layerName: string;
  active: boolean;
  mode: KnobMode;
  ppr: number;
  torqueLimit: number;
  disabled: boolean;
  keyUp: number;
  keyDown: number;
  kind: KnobFunctionKind;
  icon: number;
};

export type KnobPref = {
  layerId: number;
  active: boolean;
} & Partial<Omit<KnobPrefFieldValues, 'active'>>;

export type KnobConfig = {
  demo: boolean;
  mode: KnobMode;
  prefs: KnobPref[];
  activeLayer?: number;
};

export type KnobLayout = {
  order: number[];
  disabled: number[];
};

export type KnobDemoConfig = {
  demo: boolean;
  mode: KnobMode;
};

export type KnobPrefUpdate = {
  layerId: number;
  active: boolean;
} & Partial<Omit<KnobPrefFieldValues, 'active' | 'disabled' | 'kind'>>;

export type RgbColor = {
  h: number;
  s: number;
  b: number;
};

export type RgbState = {
  on: boolean;
  color?: RgbColor;
  effect?: RgbEffect;
  speed?: number;
};

export type EinkImageOptions = {
  threshold?: number;
  invert?: boolean;
  dither?: boolean;
};

export type EinkState =
  | {present: false}
  | {
      present: true;
      id: number;
      threshold: number;
      invert: boolean;
      dither: boolean;
      width: number;
      height: number;
      bits: Uint8Array;
    };

export type RgbIndicator = {
  enable?: boolean;
  brightness?: number;
  hue?: number;
  saturation?: number;
  effect?: RgbEffect;
};

export type ScreenConfig = {
  longPressMs: number;
  heatHalfLifeMs: number;
  wpmWindowS: number;
  page: ScreenPage;
  vuStyleId?: number;
  language?: ScreenLanguage;
  pageOrder: ScreenPage[];
  pageDisabled: ScreenPage[];
};

export type ScreenConfigUpdate = Partial<ScreenConfig>;
