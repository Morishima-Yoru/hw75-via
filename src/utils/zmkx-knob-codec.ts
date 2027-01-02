import {DynamicFailure} from './dynamic-failure';
import {
  KNOB_PREF_FIELD_IDS,
  KNOB_PREF_PATCH_FIELDS,
  type KnobPrefPatchField,
} from './knob-domain';
import {
  isKnobIcon,
  isValidKnobPpr,
  isValidKnobTorque,
  knobLayerNameError,
} from './zmkx-schema';
import {
  KNOB_FUNCTION_KINDS,
  KNOB_MODES,
  type KnobConfig,
  type KnobDemoConfig,
  type KnobLayout,
  type KnobPref,
  type KnobPrefUpdate,
} from './zmkx-types';
import {
  appendBoolField,
  appendBytesField,
  appendFloatField,
  appendUintField,
  assertEnum,
  boolField,
  enumField,
  floatField,
  getRequest,
  parseFields,
  replyPayload,
  request,
  textField,
  uintField,
  type WireField,
} from './zmkx-wire';

const encoder = new TextEncoder();

type KnobPrefFieldEncoder = (payload: number[], value: unknown) => void;

function appendKeycodeField(
  payload: number[],
  fieldId: number,
  value: unknown,
) {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > 0xffffffff
  ) {
    throw new Error('Invalid knob keybind keycode.');
  }
  appendUintField(payload, fieldId, value);
}

const KNOB_PREF_FIELD_ENCODERS: {
  readonly [K in KnobPrefPatchField]: KnobPrefFieldEncoder;
} = {
  layerName(payload, value) {
    if (typeof value !== 'string') {
      throw new Error('Invalid knob layer name.');
    }
    const bytes = encoder.encode(value);
    if (knobLayerNameError(value, bytes.length)) {
      throw new Error('Invalid knob layer name.');
    }
    appendBytesField(payload, KNOB_PREF_FIELD_IDS.layerName, bytes);
  },
  active(payload, value) {
    appendBoolField(payload, KNOB_PREF_FIELD_IDS.active, value as boolean);
  },
  mode(payload, value) {
    assertEnum(value, KNOB_MODES, 'knob mode');
    appendUintField(payload, KNOB_PREF_FIELD_IDS.mode, value);
  },
  ppr(payload, value) {
    if (!isValidKnobPpr(value)) {
      throw new Error('Invalid knob PPR.');
    }
    appendUintField(payload, KNOB_PREF_FIELD_IDS.ppr, value);
  },
  torqueLimit(payload, value) {
    if (!isValidKnobTorque(value)) {
      throw new Error('Invalid knob torque limit.');
    }
    appendFloatField(payload, KNOB_PREF_FIELD_IDS.torqueLimit, value);
  },
  keyUp(payload, value) {
    appendKeycodeField(payload, KNOB_PREF_FIELD_IDS.keyUp, value);
  },
  keyDown(payload, value) {
    appendKeycodeField(payload, KNOB_PREF_FIELD_IDS.keyDown, value);
  },
  icon(payload, value) {
    if (!isKnobIcon(value)) {
      throw new Error('Invalid knob icon.');
    }
    appendUintField(payload, KNOB_PREF_FIELD_IDS.icon, value);
  },
};

function getKnobConfigRequest() {
  return getRequest(3);
}

function setKnobConfigRequest(config: KnobDemoConfig) {
  if (!config || typeof config !== 'object') {
    throw new Error('Invalid knob config.');
  }
  assertEnum(config.mode, KNOB_MODES, 'knob mode');
  const payload: number[] = [];
  appendBoolField(payload, 1, config.demo);
  appendUintField(payload, 2, config.mode);
  return request(4, 3, new Uint8Array(payload));
}

function setKnobLayoutRequest(layout: KnobLayout) {
  if (!layout || typeof layout !== 'object') {
    throw new Error('Invalid knob layout.');
  }
  const layerIds = (value: unknown, label: string, allowEmpty: boolean) => {
    if (!Array.isArray(value) || (!allowEmpty && value.length === 0)) {
      throw new Error(`Invalid knob layer ${label}.`);
    }
    const ids: number[] = [];
    const seen = new Set<number>();
    for (const id of value) {
      if (!Number.isInteger(id) || id < 0 || id > 0xffffffff || seen.has(id)) {
        throw new Error(`Invalid knob layer ${label}.`);
      }
      seen.add(id);
      ids.push(id);
    }
    return ids;
  };
  const order = layerIds(layout.order, 'order', false);
  const disabled = layerIds(layout.disabled, 'disabled list', true);
  const payload: number[] = [];
  for (const layerId of order) appendUintField(payload, 1, layerId);
  for (const layerId of disabled) appendUintField(payload, 2, layerId);
  return request(12, 9, new Uint8Array(payload));
}

function updateKnobPrefRequest(pref: KnobPrefUpdate) {
  if (!pref || typeof pref !== 'object') {
    throw new Error('Invalid knob preference.');
  }
  const payload: number[] = [];
  appendUintField(payload, KNOB_PREF_FIELD_IDS.layerId, pref.layerId);
  for (const field of KNOB_PREF_PATCH_FIELDS) {
    const value = pref[field];
    if (value === undefined && field !== 'active') continue;
    KNOB_PREF_FIELD_ENCODERS[field](payload, value);
  }
  return request(9, 6, new Uint8Array(payload));
}

function readKnobPref(fields: WireField[]): KnobPref {
  const layerName = textField(fields, KNOB_PREF_FIELD_IDS.layerName, false);
  const mode = enumField(fields, KNOB_PREF_FIELD_IDS.mode, KNOB_MODES, false);
  const ppr = uintField(fields, KNOB_PREF_FIELD_IDS.ppr, false);
  const torqueLimit = floatField(
    fields,
    KNOB_PREF_FIELD_IDS.torqueLimit,
    false,
  );
  const disabled = boolField(fields, KNOB_PREF_FIELD_IDS.disabled, false);
  const keyUp = uintField(fields, KNOB_PREF_FIELD_IDS.keyUp, false);
  const keyDown = uintField(fields, KNOB_PREF_FIELD_IDS.keyDown, false);
  const kind = enumField(
    fields,
    KNOB_PREF_FIELD_IDS.kind,
    KNOB_FUNCTION_KINDS,
    false,
  );
  const icon = uintField(fields, KNOB_PREF_FIELD_IDS.icon, false);
  if (icon !== undefined && !isKnobIcon(icon)) {
    throw new DynamicFailure('invalidReply');
  }
  return {
    layerId: uintField(fields, KNOB_PREF_FIELD_IDS.layerId, true)!,
    ...(layerName !== undefined ? {layerName} : {}),
    active: boolField(fields, KNOB_PREF_FIELD_IDS.active, true)!,
    ...(mode !== undefined ? {mode} : {}),
    ...(ppr !== undefined ? {ppr} : {}),
    ...(torqueLimit !== undefined ? {torqueLimit} : {}),
    ...(disabled !== undefined ? {disabled} : {}),
    ...(keyUp !== undefined ? {keyUp} : {}),
    ...(keyDown !== undefined ? {keyDown} : {}),
    ...(kind !== undefined ? {kind} : {}),
    ...(icon !== undefined ? {icon} : {}),
  };
}

function readKnobConfig(fields: WireField[]): KnobConfig {
  const prefs = fields
    .filter((field) => field.id === 5)
    .map((field) => {
      if (field.wire !== 2 || !(field.value instanceof Uint8Array)) {
        throw new DynamicFailure('invalidReply');
      }
      return readKnobPref(parseFields(field.value));
    });
  const activeLayer = uintField(fields, 6, false);
  return {
    demo: boolField(fields, 1, true)!,
    mode: enumField(fields, 2, KNOB_MODES, true)!,
    prefs,
    ...(activeLayer !== undefined ? {activeLayer} : {}),
  };
}

function readKnobConfigReply(body: Uint8Array): KnobConfig {
  return readKnobConfig(replyPayload(body, 3, 5));
}

function readKnobSetConfigReply(body: Uint8Array): KnobConfig {
  return readKnobConfig(replyPayload(body, 4, 5));
}

function readKnobPrefReply(body: Uint8Array): KnobPref {
  return readKnobPref(replyPayload(body, 9, 8));
}

function readKnobLayoutReply(body: Uint8Array): KnobConfig {
  return readKnobConfig(replyPayload(body, 12, 10));
}

export const knobCodec = {
  getConfigRequest: getKnobConfigRequest,
  readConfigReply: readKnobConfigReply,
  setDemoConfigRequest: setKnobConfigRequest,
  readSetConfigReply: readKnobSetConfigReply,
  setLayoutRequest: setKnobLayoutRequest,
  readLayoutReply: readKnobLayoutReply,
  updatePrefRequest: updateKnobPrefRequest,
  readPrefReply: readKnobPrefReply,
};
