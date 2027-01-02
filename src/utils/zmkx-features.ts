export const FEATURES = [
  {id: 1, key: 'rgb', label: 'RGB'},
  {id: 2, key: 'eink', label: 'E-Ink'},
  {id: 3, key: 'knob', label: 'Knob'},
  {id: 4, key: 'knobPrefs', label: 'Knob preferences'},
  {id: 5, key: 'rgbFullControl', label: 'RGB full control'},
  {id: 6, key: 'rgbIndicator', label: 'RGB indicator'},
  {id: 7, key: 'knobProfileSwitch', label: 'Knob profile switch'},
  {id: 8, key: 'knobSpringReport', label: 'Knob spring report'},
  {id: 9, key: 'knobLayout', label: 'Knob layout'},
  {id: 10, key: 'screen', label: 'Screen'},
  {id: 11, key: 'screenVuStyle', label: 'VU style'},
  {id: 12, key: 'screenLanguage', label: 'OLED language'},
  {id: 13, key: 'knobKeybind', label: 'Knob keybind'},
  {id: 14, key: 'rgbIndicatorEffect', label: 'RGB indicator effect'},
  {id: 15, key: 'screenPages', label: 'OLED pages'},
  {id: 16, key: 'knobDynamicKeybind', label: 'Knob dynamic keybind'},
  {id: 17, key: 'knobPrefPatch', label: 'Knob preference patch'},
  {id: 18, key: 'rgbSpeed', label: 'RGB speed'},
  {id: 19, key: 'knobActiveLayer', label: 'Knob active layer'},
  {id: 20, key: 'einkReadback', label: 'E-Ink readback'},
] as const;

export type DynamicFeature = (typeof FEATURES)[number]['key'];
export type FeatureMetadata = (typeof FEATURES)[number];

const BY_ID = new Map<number, FeatureMetadata>(
  FEATURES.map((feature) => [feature.id, feature] as const),
);
const BY_KEY = new Map<string, FeatureMetadata>(
  FEATURES.map((feature) => [feature.key, feature] as const),
);

export function featureById(id: number): DynamicFeature | undefined {
  return BY_ID.get(id)?.key;
}

export function isKnownFeatureId(id: number) {
  return BY_ID.has(id);
}

export function featureLabel(feature: string) {
  return BY_KEY.get(feature)?.label ?? feature;
}
