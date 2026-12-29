import {
  KNOB_LIMITS,
  isKnobIcon,
  isValidKnobPpr,
  isValidKnobTorque,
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
  INVALID_REPLY,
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
  appendUintField(payload, 1, pref.layerId);
  if (pref.layerName !== undefined) {
    if (typeof pref.layerName !== 'string' || !pref.layerName.trim()) {
      throw new Error('Invalid knob layer name.');
    }
    const bytes = encoder.encode(pref.layerName);
    if (!bytes.length || bytes.length > KNOB_LIMITS.layerNameMaxBytes) {
      throw new Error('Invalid knob layer name.');
    }
    appendBytesField(payload, 2, bytes);
  }
  appendBoolField(payload, 3, pref.active);
  if (pref.mode !== undefined) {
    assertEnum(pref.mode, KNOB_MODES, 'knob mode');
    appendUintField(payload, 4, pref.mode);
  }
  if (pref.ppr !== undefined) {
    if (!isValidKnobPpr(pref.ppr)) {
      throw new Error('Invalid knob PPR.');
    }
    appendUintField(payload, 5, pref.ppr);
  }
  if (pref.torqueLimit !== undefined) {
    if (!isValidKnobTorque(pref.torqueLimit)) {
      throw new Error('Invalid knob torque limit.');
    }
    appendFloatField(payload, 6, pref.torqueLimit);
  }
  for (const [field, value] of [
    [8, pref.keyUp],
    [9, pref.keyDown],
  ] as const) {
    if (value === undefined) continue;
    if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
      throw new Error('Invalid knob keybind keycode.');
    }
    appendUintField(payload, field, value);
  }
  if (pref.icon !== undefined) {
    if (!isKnobIcon(pref.icon)) {
      throw new Error('Invalid knob icon.');
    }
    appendUintField(payload, 11, pref.icon);
  }
  return request(9, 6, new Uint8Array(payload));
}

function readKnobPref(fields: WireField[]): KnobPref {
  const layerName = textField(fields, 2, false);
  const mode = enumField(fields, 4, KNOB_MODES, false);
  const ppr = uintField(fields, 5, false);
  const torqueLimit = floatField(fields, 6, false);
  const disabled = boolField(fields, 7, false);
  const keyUp = uintField(fields, 8, false);
  const keyDown = uintField(fields, 9, false);
  const kind = enumField(fields, 10, KNOB_FUNCTION_KINDS, false);
  const icon = uintField(fields, 11, false);
  if (icon !== undefined && !isKnobIcon(icon)) {
    throw new Error(INVALID_REPLY);
  }
  return {
    layerId: uintField(fields, 1, true)!,
    ...(layerName !== undefined ? {layerName} : {}),
    active: boolField(fields, 3, true)!,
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
        throw new Error(INVALID_REPLY);
      }
      return readKnobPref(parseFields(field.value));
    });
  return {
    demo: boolField(fields, 1, true)!,
    mode: enumField(fields, 2, KNOB_MODES, true)!,
    prefs,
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
