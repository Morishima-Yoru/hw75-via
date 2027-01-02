import type {
  DynamicFeature,
  KnobConfig,
  KnobLayout,
  KnobMode,
  KnobPref,
  KnobPrefUpdate,
} from './zmkx-types';

export const KNOB_MODE_IDS = {
  disable: 0,
  inertia: 1,
  encoder: 2,
  spring: 3,
  damped: 4,
  spin: 5,
  ratchet: 6,
  switch: 7,
} as const satisfies Record<string, KnobMode>;

export type KnobModeOption = {
  readonly value: KnobMode;
  readonly label: string;
};

type KnobModeSpec = KnobModeOption & {
  readonly requires?: DynamicFeature;
};

const PREF_MODE_SPECS: readonly KnobModeSpec[] = [
  {value: KNOB_MODE_IDS.disable, label: 'Disable'},
  {value: KNOB_MODE_IDS.inertia, label: 'Inertia'},
  {value: KNOB_MODE_IDS.encoder, label: 'Encoder'},
  {
    value: KNOB_MODE_IDS.spring,
    label: 'Spring',
    requires: 'knobSpringReport',
  },
  {
    value: KNOB_MODE_IDS.switch,
    label: 'Switch',
    requires: 'knobProfileSwitch',
  },
];

const DEMO_MODE_SPECS: readonly KnobModeSpec[] = [
  {value: KNOB_MODE_IDS.inertia, label: 'Inertia'},
  {value: KNOB_MODE_IDS.encoder, label: 'Encoder'},
  {value: KNOB_MODE_IDS.spring, label: 'Spring'},
  {value: KNOB_MODE_IDS.damped, label: 'Damped'},
  {value: KNOB_MODE_IDS.spin, label: 'Spin'},
  {value: KNOB_MODE_IDS.ratchet, label: 'Ratchet'},
  {
    value: KNOB_MODE_IDS.switch,
    label: 'Switch',
    requires: 'knobProfileSwitch',
  },
];

export type KnobFeatureSupport = (feature: DynamicFeature) => boolean;

function knobModesFrom(
  specs: readonly KnobModeSpec[],
  supports: KnobFeatureSupport,
): KnobModeOption[] {
  return specs
    .filter((spec) => !spec.requires || supports(spec.requires))
    .map(({value, label}) => ({value, label}));
}

export function knobModeOptions(supports: KnobFeatureSupport) {
  return knobModesFrom(PREF_MODE_SPECS, supports);
}

export function knobDemoModeOptions(supports: KnobFeatureSupport) {
  return knobModesFrom(DEMO_MODE_SPECS, supports);
}

export function knobModeUi(mode: KnobMode | undefined) {
  const resolved = mode ?? KNOB_MODE_IDS.disable;
  return {
    mode: resolved,
    showSteps:
      resolved !== KNOB_MODE_IDS.spring && resolved !== KNOB_MODE_IDS.switch,
    showTorque: resolved !== KNOB_MODE_IDS.disable,
  };
}

export const KNOB_PREF_FIELD_IDS = {
  layerId: 1,
  layerName: 2,
  active: 3,
  mode: 4,
  ppr: 5,
  torqueLimit: 6,
  disabled: 7,
  keyUp: 8,
  keyDown: 9,
  kind: 10,
  icon: 11,
} as const satisfies Record<keyof KnobPref, number>;

export type KnobPrefPatchField = Exclude<keyof KnobPrefUpdate, 'layerId'>;

export const KNOB_PREF_PATCH_FIELDS = [
  'layerName',
  'active',
  'mode',
  'ppr',
  'torqueLimit',
  'keyUp',
  'keyDown',
  'icon',
] as const satisfies readonly KnobPrefPatchField[];

export function mergeKnobPref(previous: KnobPref, updated: KnobPref): KnobPref {
  const layerName = updated.layerName ?? previous.layerName;
  const icon = updated.icon ?? previous.icon;
  return {
    ...previous,
    ...updated,
    ...(layerName !== undefined ? {layerName} : {}),
    ...(icon !== undefined ? {icon} : {}),
  };
}

export function applyKnobPrefPatch(
  previous: KnobPref,
  patch: KnobPrefUpdate,
): KnobPref {
  const next: KnobPref = {...previous, active: patch.active};
  for (const field of KNOB_PREF_PATCH_FIELDS) {
    if (field === 'active') continue;
    const value = patch[field];
    if (value !== undefined) Object.assign(next, {[field]: value});
  }
  return next;
}

export type KnobPrefEdit = Partial<Omit<KnobPrefUpdate, 'layerId' | 'active'>>;

export function knobPrefEditPatch(
  pref: KnobPref,
  edit: KnobPrefEdit,
  preserveActive = false,
): KnobPrefUpdate {
  // Legacy firmware resets a pref on active:false; newer firmware can patch
  // inactive prefs when active keeps its current value.
  return {
    ...edit,
    layerId: pref.layerId,
    active: preserveActive ? pref.active : true,
  };
}

export function knobPrefActivePatch(
  pref: KnobPref,
  active: boolean,
): KnobPrefUpdate {
  return {layerId: pref.layerId, active};
}

export function updateKnobPref(
  config: KnobConfig | undefined,
  layerId: number,
  update: (pref: KnobPref) => KnobPref,
): KnobConfig | undefined {
  if (!config) return config;
  return {
    ...config,
    prefs: config.prefs.map((pref) =>
      pref.layerId === layerId ? update(pref) : pref,
    ),
  };
}

export function applyKnobPrefUpdate(
  config: KnobConfig | undefined,
  patch: KnobPrefUpdate,
): KnobConfig | undefined {
  return updateKnobPref(config, patch.layerId, (pref) =>
    applyKnobPrefPatch(pref, patch),
  );
}

export function mergeKnobPrefUpdate(
  config: KnobConfig | undefined,
  updated: KnobPref,
): KnobConfig | undefined {
  return updateKnobPref(config, updated.layerId, (pref) =>
    mergeKnobPref(pref, updated),
  );
}

export function splitKnobPrefs(prefs: readonly KnobPref[]): {
  enabled: KnobPref[];
  disabled: KnobPref[];
} {
  return {
    enabled: prefs.filter((pref) => !pref.disabled),
    disabled: prefs.filter((pref) => pref.disabled),
  };
}

export function packKnobLayout(
  enabled: readonly KnobPref[],
  disabled: readonly KnobPref[],
): KnobLayout {
  return {
    order: [...enabled, ...disabled].map((pref) => pref.layerId),
    disabled: disabled.map((pref) => pref.layerId),
  };
}
