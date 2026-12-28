import {FRAME_BYTES} from './eink-image';

// ZMKX proto2 over delimited protobuf messages and 63-byte HID reports.
export const VERSION_REQUEST = Uint8Array.of(4, 0x08, 1, 0x12, 0);
export const REPORT_ID = 1;
export const REPORT_BYTES = 63;
const PAYLOAD = REPORT_BYTES - 1;
export const INVALID_REPLY = 'Invalid reply from HW-75 Dynamic.';

function varint(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
    throw new Error('Invalid protobuf value.');
  }
  const bytes = [];
  while (value >= 128) {
    bytes.push(0x80 | (value % 128));
    value = Math.floor(value / 128);
  }
  return [...bytes, value];
}

export function imageRequest(id: number, bits: Uint8Array) {
  if (bits.length !== FRAME_BYTES) throw new Error('Invalid image size.');
  const size = varint(bits.length);
  // Retain the web client's deprecated bits_length (field 2) for compatibility.
  const image = [0x08, ...varint(id), 0x10, ...size, 0x1a, ...size, ...bits];
  const body = [0x08, 7, 0x2a, ...varint(image.length), ...image];
  return new Uint8Array([...varint(body.length), ...body]);
}

export function* reports(message: Uint8Array) {
  // A short fragment terminates an outbound message, even an empty one.
  for (let pos = 0; pos <= message.length; pos += PAYLOAD) {
    const packet = new Uint8Array(REPORT_BYTES);
    const chunk = message.subarray(pos, pos + PAYLOAD);
    packet[0] = chunk.length;
    packet.set(chunk, 1);
    yield packet;
  }
}

function readUint(data: Uint8Array, start: number): [number, number] {
  let value = 0;
  for (let i = start; i < data.length && i < start + 5; i++) {
    const byte = data[i];
    value += (byte & 0x7f) * 2 ** (7 * (i - start));
    if (byte < 128) {
      if (value > 0xffffffff || (i !== start && byte === 0)) break;
      return [value, i + 1];
    }
  }
  throw new Error(INVALID_REPLY);
}

export function replyBuffer() {
  // Firmware TX is limited to 4096 bytes and does not append an empty EOF.
  const data = new Uint8Array(4096);
  let used = 0;
  return (report: DataView) => {
    if (report.byteLength !== REPORT_BYTES) throw new Error(INVALID_REPLY);
    const count = report.getUint8(0);
    if (!count || count > PAYLOAD || used + count > data.length) {
      throw new Error(INVALID_REPLY);
    }
    data.set(new Uint8Array(report.buffer, report.byteOffset + 1, count), used);
    used += count;
    const [length, start] = readUint(data.subarray(0, used), 0);
    const end = start + length;
    if (used === end) return data.subarray(start, end);
    if (used > end || end > data.length || count < PAYLOAD) {
      throw new Error(INVALID_REPLY);
    }
  };
}

export const FEATURE_IDS = {
  rgb: 1,
  eink: 2,
  knob: 3,
  knobPrefs: 4,
  rgbFullControl: 5,
  rgbIndicator: 6,
  knobProfileSwitch: 7,
  knobSpringReport: 8,
  knobLayout: 9,
  screen: 10,
  screenVuStyle: 11,
  screenLanguage: 12,
  knobKeybind: 13,
  rgbIndicatorEffect: 14,
  screenPages: 15,
  knobDynamicKeybind: 16,
} as const;
export type DynamicFeature = keyof typeof FEATURE_IDS;

const FEATURE_BY_ID: Readonly<Record<number, DynamicFeature>> = {
  1: 'rgb',
  2: 'eink',
  3: 'knob',
  4: 'knobPrefs',
  5: 'rgbFullControl',
  6: 'rgbIndicator',
  7: 'knobProfileSwitch',
  8: 'knobSpringReport',
  9: 'knobLayout',
  10: 'screen',
  11: 'screenVuStyle',
  12: 'screenLanguage',
  13: 'knobKeybind',
  14: 'rgbIndicatorEffect',
  15: 'screenPages',
  16: 'knobDynamicKeybind',
};

export const KNOB_MODES = [0, 1, 2, 3, 4, 5, 6, 7] as const;
export type KnobMode = (typeof KNOB_MODES)[number];
export const KNOB_FUNCTION_KINDS = [0, 1] as const;
export type KnobFunctionKind = (typeof KNOB_FUNCTION_KINDS)[number];
export const KNOB_ICON_MIN = 0xf101;
export const KNOB_ICON_MAX = 0xf1b4;
export const KNOB_LAYER_NAME_MAX_BYTES = 31;
export const RGB_EFFECTS = [0, 1, 2, 3] as const;
export type RgbEffect = (typeof RGB_EFFECTS)[number];
export const RGB_COMMANDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
export type RgbCommand = (typeof RGB_COMMANDS)[number];
export const CONTROL_MODES = [0, 1, 2] as const;
export type ControlMode = (typeof CONTROL_MODES)[number];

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

export type KnobPref = {
  layerId: number;
  layerName?: string;
  active: boolean;
  mode?: KnobMode;
  ppr?: number;
  torqueLimit?: number;
  disabled?: boolean;
  keyUp?: number;
  keyDown?: number;
  kind?: KnobFunctionKind;
  icon?: number;
};

export type KnobConfig = {
  demo: boolean;
  mode: KnobMode;
  prefs: KnobPref[];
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
  layerName?: string;
  mode?: KnobMode;
  ppr?: number;
  torqueLimit?: number;
  keyUp?: number;
  keyDown?: number;
  icon?: number;
};

export type RgbColor = {
  h: number;
  s: number;
  b: number;
};

export type RgbState = {
  on: boolean;
  color?: RgbColor;
  effect?: RgbEffect;
};

export type RgbIndicator = {
  enable?: boolean;
  brightness?: number;
  hue?: number;
  saturation?: number;
  effect?: RgbEffect;
};

export const SCREEN_PAGES = [0, 1, 2] as const;
export type ScreenPage = (typeof SCREEN_PAGES)[number];
export const SCREEN_LANGUAGES = [0, 1, 2] as const;
export type ScreenLanguage = (typeof SCREEN_LANGUAGES)[number];
export const VU_STYLE_MAX_BYTES = 160;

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

type WireField = {
  id: number;
  wire: number;
  value: number | Uint8Array;
};

function parseFields(data: Uint8Array): WireField[] {
  const values: WireField[] = [];
  let pos = 0;
  while (pos < data.length) {
    const [key, start] = readUint(data, pos);
    const id = Math.floor(key / 8);
    const wire = key & 7;
    if (!id) throw new Error(INVALID_REPLY);
    let value: number | Uint8Array;
    let next: number;
    if (wire === 0) {
      [value, next] = readUint(data, start);
    } else if (wire === 1) {
      if (start + 8 > data.length) throw new Error(INVALID_REPLY);
      value = data.slice(start, start + 8);
      next = start + 8;
    } else if (wire === 2) {
      const [length, offset] = readUint(data, start);
      if (offset + length > data.length) throw new Error(INVALID_REPLY);
      value = data.subarray(offset, offset + length);
      next = offset + length;
    } else if (wire === 5) {
      if (start + 4 > data.length) throw new Error(INVALID_REPLY);
      value = data.slice(start, start + 4);
      next = start + 4;
    } else {
      throw new Error(INVALID_REPLY);
    }
    values.push({id, wire, value});
    pos = next;
  }
  return values;
}

function singleField(
  fields: WireField[],
  id: number,
  wire: number,
  required: boolean,
) {
  const matches = fields.filter((field) => field.id === id);
  if (matches.length > 1) throw new Error(INVALID_REPLY);
  if (!matches.length) {
    if (required) throw new Error(INVALID_REPLY);
    return undefined;
  }
  if (matches[0].wire !== wire) throw new Error(INVALID_REPLY);
  return matches[0];
}

function bytesField(fields: WireField[], id: number, required: boolean) {
  const value = singleField(fields, id, 2, required)?.value;
  if (value === undefined) return undefined;
  if (!(value instanceof Uint8Array)) throw new Error(INVALID_REPLY);
  return value;
}

function uintField(fields: WireField[], id: number, required: boolean) {
  const value = singleField(fields, id, 0, required)?.value;
  if (value === undefined) return undefined;
  if (typeof value !== 'number') throw new Error(INVALID_REPLY);
  return value;
}

function uintListField(fields: WireField[], id: number) {
  const matches = fields.filter((field) => field.id === id);
  if (!matches.length) return undefined;
  const values: number[] = [];
  for (const field of matches) {
    if (field.wire === 0) {
      if (typeof field.value !== 'number') throw new Error(INVALID_REPLY);
      values.push(field.value);
    } else if (field.wire === 2) {
      if (!(field.value instanceof Uint8Array)) throw new Error(INVALID_REPLY);
      let pos = 0;
      while (pos < field.value.length) {
        const [value, next] = readUint(field.value, pos);
        values.push(value);
        pos = next;
      }
    } else {
      throw new Error(INVALID_REPLY);
    }
  }
  return values;
}

function boolField(fields: WireField[], id: number, required: boolean) {
  const value = uintField(fields, id, required);
  if (value === undefined) return undefined;
  if (value !== 0 && value !== 1) throw new Error(INVALID_REPLY);
  return value === 1;
}

function floatField(fields: WireField[], id: number, required: boolean) {
  const value = singleField(fields, id, 5, required)?.value;
  if (value === undefined) return undefined;
  if (!(value instanceof Uint8Array) || value.length !== 4) {
    throw new Error(INVALID_REPLY);
  }
  const number = new DataView(
    value.buffer,
    value.byteOffset,
    value.byteLength,
  ).getFloat32(0, true);
  if (!Number.isFinite(number)) throw new Error(INVALID_REPLY);
  return number;
}

function enumField<T extends number>(
  fields: WireField[],
  id: number,
  allowed: readonly T[],
  required: boolean,
) {
  const value = uintField(fields, id, required);
  if (value === undefined) return undefined;
  if (!allowed.includes(value as T)) throw new Error(INVALID_REPLY);
  return value as T;
}

const decoder = new TextDecoder('utf-8', {fatal: true});
const encoder = new TextEncoder();

function textField(fields: WireField[], id: number, required: boolean) {
  const value = bytesField(fields, id, required);
  if (value === undefined) return undefined;
  return decoder.decode(value);
}

function replyPayload(body: Uint8Array, action: number, tag: number) {
  const reply = parseFields(body);
  const actionField = singleField(reply, 1, 0, true);
  const payload = singleField(reply, tag, 2, true);
  if (actionField?.value !== action || reply.length !== 2) {
    throw new Error(INVALID_REPLY);
  }
  if (!(payload?.value instanceof Uint8Array)) {
    throw new Error(INVALID_REPLY);
  }
  return parseFields(payload.value);
}

export function readVersion(body: Uint8Array): DynamicInfo {
  const version = replyPayload(body, 1, 3);
  const text = (id: number) => {
    const value = textField(version, id, true)?.trim();
    if (!value) throw new Error(INVALID_REPLY);
    return value;
  };
  const enabled = new Set<number>();
  const seen = new Set<number>();
  const featureBytes = bytesField(version, 4, false);
  if (featureBytes) {
    for (const field of parseFields(featureBytes)) {
      if (field.wire !== 0 || (field.value !== 0 && field.value !== 1)) {
        throw new Error(INVALID_REPLY);
      }
      if (seen.has(field.id)) throw new Error(INVALID_REPLY);
      seen.add(field.id);
      if (field.value === 1) enabled.add(field.id);
    }
  }
  const rawFeatures = [...enabled].sort((a, b) => a - b);
  const features = rawFeatures
    .map((id) => FEATURE_BY_ID[id])
    .filter((name): name is DynamicFeature => name !== undefined);
  return {
    zephyr: text(1),
    zmk: text(2),
    app: text(3),
    features,
    rawFeatures,
  };
}

export function readMotorStateReply(body: Uint8Array): MotorState {
  const state = replyPayload(body, 2, 4);
  return {
    timestamp: uintField(state, 1, true)!,
    controlMode: enumField(state, 2, CONTROL_MODES, true)!,
    currentAngle: floatField(state, 3, true)!,
    currentVelocity: floatField(state, 4, true)!,
    targetAngle: floatField(state, 5, true)!,
    targetVelocity: floatField(state, 6, true)!,
    targetVoltage: floatField(state, 7, true)!,
  };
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
  if (icon !== undefined && (icon < KNOB_ICON_MIN || icon > KNOB_ICON_MAX)) {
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

export function readKnobConfigReply(body: Uint8Array): KnobConfig {
  return readKnobConfig(replyPayload(body, 3, 5));
}

export function readKnobSetConfigReply(body: Uint8Array): KnobConfig {
  return readKnobConfig(replyPayload(body, 4, 5));
}

export function readKnobPrefReply(body: Uint8Array): KnobPref {
  return readKnobPref(replyPayload(body, 9, 8));
}

export function readKnobLayoutReply(body: Uint8Array): KnobConfig {
  return readKnobConfig(replyPayload(body, 12, 10));
}

function readRgbState(fields: WireField[]): RgbState {
  const colorBytes = bytesField(fields, 2, false);
  let color: RgbColor | undefined;
  if (colorBytes) {
    const nested = parseFields(colorBytes);
    color = {
      h: uintField(nested, 1, true)!,
      s: uintField(nested, 2, true)!,
      b: uintField(nested, 3, true)!,
    };
  }
  const effect = enumField(fields, 3, RGB_EFFECTS, false);
  return {
    on: boolField(fields, 1, true)!,
    ...(color !== undefined ? {color} : {}),
    ...(effect !== undefined ? {effect} : {}),
  };
}

export function readRgbControlReply(body: Uint8Array): RgbState {
  return readRgbState(replyPayload(body, 5, 6));
}

export function readRgbStateReply(body: Uint8Array): RgbState {
  return readRgbState(replyPayload(body, 6, 6));
}

export function readRgbSetStateReply(body: Uint8Array): RgbState {
  return readRgbState(replyPayload(body, 8, 6));
}

function readRgbIndicator(fields: WireField[]): RgbIndicator {
  const enable = boolField(fields, 1, false);
  const brightness = uintField(fields, 2, false);
  const hue = uintField(fields, 4, false);
  const saturation = uintField(fields, 5, false);
  const effect = enumField(fields, 6, RGB_EFFECTS, false);
  if (brightness !== undefined && brightness > 255) {
    throw new Error(INVALID_REPLY);
  }
  if (hue !== undefined && hue >= 360) throw new Error(INVALID_REPLY);
  if (saturation !== undefined && saturation > 100) {
    throw new Error(INVALID_REPLY);
  }
  return {
    ...(enable !== undefined ? {enable} : {}),
    ...(brightness !== undefined ? {brightness} : {}),
    ...(hue !== undefined ? {hue} : {}),
    ...(saturation !== undefined ? {saturation} : {}),
    ...(effect !== undefined ? {effect} : {}),
  };
}

export function readRgbIndicatorReply(body: Uint8Array): RgbIndicator {
  return readRgbIndicator(replyPayload(body, 10, 9));
}

export function readRgbSetIndicatorReply(body: Uint8Array): RgbIndicator {
  return readRgbIndicator(replyPayload(body, 11, 9));
}

function isScreenPage(value: unknown): value is ScreenPage {
  return (SCREEN_PAGES as readonly unknown[]).includes(value);
}

function decodeScreenPages(
  order: number[] | undefined,
  disabled: number[] | undefined,
): {pageOrder: ScreenPage[]; pageDisabled: ScreenPage[]} {
  let pageOrder: ScreenPage[];
  if (order === undefined) {
    pageOrder = [...SCREEN_PAGES];
  } else {
    if (order.length !== SCREEN_PAGES.length) {
      throw new Error(INVALID_REPLY);
    }
    const seen = new Set<number>();
    for (const page of order) {
      if (!isScreenPage(page) || seen.has(page)) {
        throw new Error(INVALID_REPLY);
      }
      seen.add(page);
    }
    pageOrder = order as ScreenPage[];
  }

  const pageDisabled: ScreenPage[] = [];
  if (disabled !== undefined) {
    const seen = new Set<number>();
    for (const page of disabled) {
      if (!isScreenPage(page) || seen.has(page)) {
        throw new Error(INVALID_REPLY);
      }
      seen.add(page);
      pageDisabled.push(page);
    }
    if (pageDisabled.length >= SCREEN_PAGES.length) {
      throw new Error(INVALID_REPLY);
    }
  }

  return {pageOrder, pageDisabled};
}

function readScreenConfig(fields: WireField[]): ScreenConfig {
  const longPressMs = uintField(fields, 1, true)!;
  const heatHalfLifeMs = uintField(fields, 2, true)!;
  const wpmWindowS = uintField(fields, 3, true)!;
  const page = enumField(fields, 4, SCREEN_PAGES, true)!;
  if (longPressMs < 200 || longPressMs > 2000) {
    throw new Error(INVALID_REPLY);
  }
  if (heatHalfLifeMs < 100 || heatHalfLifeMs > 2000) {
    throw new Error(INVALID_REPLY);
  }
  if (wpmWindowS < 1 || wpmWindowS > 10) {
    throw new Error(INVALID_REPLY);
  }
  const vuStyleId = uintField(fields, 5, false);
  const language = enumField(fields, 6, SCREEN_LANGUAGES, false);
  const {pageOrder, pageDisabled} = decodeScreenPages(
    uintListField(fields, 7),
    uintListField(fields, 8),
  );
  if (pageDisabled.includes(page)) {
    throw new Error(INVALID_REPLY);
  }
  return {
    longPressMs,
    heatHalfLifeMs,
    wpmWindowS,
    page,
    ...(vuStyleId !== undefined ? {vuStyleId} : {}),
    ...(language !== undefined ? {language} : {}),
    pageOrder,
    pageDisabled,
  };
}

export function readScreenConfigReply(body: Uint8Array): ScreenConfig {
  return readScreenConfig(replyPayload(body, 13, 11));
}

export function readScreenSetConfigReply(body: Uint8Array): ScreenConfig {
  return readScreenConfig(replyPayload(body, 14, 11));
}

export function checkImageReply(body: Uint8Array, id: number) {
  const image = replyPayload(body, 7, 7);
  if (uintField(image, 1, true) !== id) {
    throw new Error('The image ID did not match.');
  }
  return id;
}

export function setVuStyleRequest(id: number, program: Uint8Array) {
  if (!Number.isInteger(id) || id < 0 || id > 0xffffffff) {
    throw new Error('Invalid VU style ID.');
  }
  if (
    !(program instanceof Uint8Array) ||
    !program.length ||
    program.length > VU_STYLE_MAX_BYTES
  ) {
    throw new Error('Invalid VU style program.');
  }
  const payload: number[] = [];
  appendUintField(payload, 1, id);
  appendBytesField(payload, 2, program);
  return request(15, 11, new Uint8Array(payload));
}

export function readVuStyleReply(body: Uint8Array, id: number) {
  const style = replyPayload(body, 15, 12);
  if (uintField(style, 1, true) !== id) {
    throw new Error('The VU style ID did not match.');
  }
  return id;
}

function appendKey(target: number[], id: number, wire: number) {
  if (!Number.isInteger(id) || id < 1 || id > 0x1fffffff) {
    throw new Error('Invalid protobuf field.');
  }
  target.push(...varint(id * 8 + wire));
}

function appendUintField(target: number[], id: number, value: number) {
  appendKey(target, id, 0);
  target.push(...varint(value));
}

function appendBoolField(target: number[], id: number, value: boolean) {
  if (typeof value !== 'boolean') throw new Error('Invalid boolean value.');
  appendUintField(target, id, value ? 1 : 0);
}

function appendBytesField(target: number[], id: number, value: Uint8Array) {
  appendKey(target, id, 2);
  target.push(...varint(value.length), ...value);
}

function appendFloatField(target: number[], id: number, value: number) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error('Invalid float value.');
  }
  const bytes = new Uint8Array(4);
  const view = new DataView(bytes.buffer);
  view.setFloat32(0, value, true);
  if (!Number.isFinite(view.getFloat32(0, true))) {
    throw new Error('Float value out of range.');
  }
  appendKey(target, id, 5);
  target.push(...bytes);
}

function assertEnum<T extends number>(
  value: unknown,
  allowed: readonly T[],
  label: string,
): asserts value is T {
  if (!allowed.includes(value as T)) throw new Error(`Invalid ${label}.`);
}

function delimited(body: number[]) {
  return new Uint8Array([...varint(body.length), ...body]);
}

function request(action: number, payloadField: number, payload: Uint8Array) {
  const body: number[] = [];
  appendUintField(body, 1, action);
  appendBytesField(body, payloadField, payload);
  return delimited(body);
}

function getRequest(action: number) {
  return request(action, 2, new Uint8Array());
}

export function getMotorStateRequest() {
  return getRequest(2);
}

export function getKnobConfigRequest() {
  return getRequest(3);
}

export function setKnobConfigRequest(config: KnobDemoConfig) {
  if (!config || typeof config !== 'object') {
    throw new Error('Invalid knob config.');
  }
  assertEnum(config.mode, KNOB_MODES, 'knob mode');
  const payload: number[] = [];
  appendBoolField(payload, 1, config.demo);
  appendUintField(payload, 2, config.mode);
  return request(4, 3, new Uint8Array(payload));
}

export function setKnobLayoutRequest(layout: KnobLayout) {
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

export function updateKnobPrefRequest(pref: KnobPrefUpdate) {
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
    if (!bytes.length || bytes.length > KNOB_LAYER_NAME_MAX_BYTES) {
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
    if (!Number.isInteger(pref.ppr) || pref.ppr < 8 || pref.ppr > 96) {
      throw new Error('Invalid knob PPR.');
    }
    appendUintField(payload, 5, pref.ppr);
  }
  if (pref.torqueLimit !== undefined) {
    if (
      typeof pref.torqueLimit !== 'number' ||
      !Number.isFinite(pref.torqueLimit) ||
      pref.torqueLimit < 0 ||
      pref.torqueLimit > 3
    ) {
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
    if (
      !Number.isInteger(pref.icon) ||
      pref.icon < KNOB_ICON_MIN ||
      pref.icon > KNOB_ICON_MAX
    ) {
      throw new Error('Invalid knob icon.');
    }
    appendUintField(payload, 11, pref.icon);
  }
  return request(9, 6, new Uint8Array(payload));
}

export function rgbControlRequest(command: RgbCommand) {
  assertEnum(command, RGB_COMMANDS, 'RGB command');
  const payload: number[] = [];
  appendUintField(payload, 1, command);
  return request(5, 4, new Uint8Array(payload));
}

export function getRgbStateRequest() {
  return getRequest(6);
}

export function setRgbStateRequest(state: RgbState) {
  if (!state || typeof state !== 'object') {
    throw new Error('Invalid RGB state.');
  }
  const payload: number[] = [];
  appendBoolField(payload, 1, state.on);
  if (state.color !== undefined) {
    if (!state.color || typeof state.color !== 'object') {
      throw new Error('Invalid RGB color.');
    }
    const color: number[] = [];
    appendUintField(color, 1, state.color.h);
    appendUintField(color, 2, state.color.s);
    appendUintField(color, 3, state.color.b);
    appendBytesField(payload, 2, new Uint8Array(color));
  }
  if (state.effect !== undefined) {
    assertEnum(state.effect, RGB_EFFECTS, 'RGB effect');
    appendUintField(payload, 3, state.effect);
  }
  return request(8, 7, new Uint8Array(payload));
}

export function getScreenConfigRequest() {
  return getRequest(13);
}

function encodeScreenPages(update: ScreenConfigUpdate) {
  const parse = (value: unknown, label: string) => {
    if (!Array.isArray(value)) throw new Error(`Invalid ${label}.`);
    const pages: ScreenPage[] = [];
    const seen = new Set<number>();
    for (const page of value) {
      if (!isScreenPage(page) || seen.has(page)) {
        throw new Error(`Invalid ${label}.`);
      }
      seen.add(page);
      pages.push(page);
    }
    return pages;
  };

  let pageOrder: ScreenPage[] | undefined;
  let pageDisabled: ScreenPage[] | undefined;
  if (update.pageOrder !== undefined) {
    pageOrder = parse(update.pageOrder, 'screen page order');
    if (pageOrder.length !== SCREEN_PAGES.length) {
      throw new Error('Invalid screen page order.');
    }
  }
  if (update.pageDisabled !== undefined) {
    pageDisabled = parse(update.pageDisabled, 'screen page disabled list');
    if (pageDisabled.length >= SCREEN_PAGES.length) {
      throw new Error('At least one screen page must be enabled.');
    }
  }
  return {pageOrder, pageDisabled};
}

export function setScreenConfigRequest(update: ScreenConfigUpdate) {
  if (!update || typeof update !== 'object') {
    throw new Error('Invalid screen configuration.');
  }
  const payload: number[] = [];
  if (update.longPressMs !== undefined) {
    if (
      !Number.isInteger(update.longPressMs) ||
      update.longPressMs < 200 ||
      update.longPressMs > 2000
    ) {
      throw new Error('Invalid long press duration.');
    }
    appendUintField(payload, 1, update.longPressMs);
  }
  if (update.heatHalfLifeMs !== undefined) {
    if (
      !Number.isInteger(update.heatHalfLifeMs) ||
      update.heatHalfLifeMs < 100 ||
      update.heatHalfLifeMs > 2000
    ) {
      throw new Error('Invalid heat half-life.');
    }
    appendUintField(payload, 2, update.heatHalfLifeMs);
  }
  if (update.wpmWindowS !== undefined) {
    if (
      !Number.isInteger(update.wpmWindowS) ||
      update.wpmWindowS < 1 ||
      update.wpmWindowS > 10
    ) {
      throw new Error('Invalid WPM window.');
    }
    appendUintField(payload, 3, update.wpmWindowS);
  }
  if (update.page !== undefined) {
    assertEnum(update.page, SCREEN_PAGES, 'screen page');
    appendUintField(payload, 4, update.page);
  }
  if (update.language !== undefined) {
    assertEnum(update.language, SCREEN_LANGUAGES, 'screen language');
    appendUintField(payload, 6, update.language);
  }
  const {pageOrder, pageDisabled} = encodeScreenPages(update);
  if (pageOrder) {
    for (const page of pageOrder) appendUintField(payload, 7, page);
  }
  if (pageDisabled) {
    for (const page of pageDisabled) appendUintField(payload, 8, page);
  }
  if (!payload.length) {
    throw new Error('No screen settings provided.');
  }
  return request(14, 10, new Uint8Array(payload));
}

export function getRgbIndicatorRequest() {
  return getRequest(10);
}

export function setRgbIndicatorRequest(indicator: RgbIndicator) {
  if (!indicator || typeof indicator !== 'object') {
    throw new Error('Invalid RGB indicator.');
  }
  const payload: number[] = [];
  if (indicator.enable !== undefined) {
    appendBoolField(payload, 1, indicator.enable);
  }
  if (indicator.brightness !== undefined) {
    if (
      !Number.isInteger(indicator.brightness) ||
      indicator.brightness < 0 ||
      indicator.brightness > 255
    ) {
      throw new Error('Invalid RGB indicator brightness.');
    }
    appendUintField(payload, 2, indicator.brightness);
  }
  if (indicator.hue !== undefined) {
    if (
      !Number.isInteger(indicator.hue) ||
      indicator.hue < 0 ||
      indicator.hue >= 360
    ) {
      throw new Error('Invalid RGB indicator hue.');
    }
    appendUintField(payload, 4, indicator.hue);
  }
  if (indicator.saturation !== undefined) {
    if (
      !Number.isInteger(indicator.saturation) ||
      indicator.saturation < 0 ||
      indicator.saturation > 100
    ) {
      throw new Error('Invalid RGB indicator saturation.');
    }
    appendUintField(payload, 5, indicator.saturation);
  }
  if (indicator.effect !== undefined) {
    assertEnum(indicator.effect, RGB_EFFECTS, 'RGB indicator effect');
    appendUintField(payload, 6, indicator.effect);
  }
  if (!payload.length) throw new Error('No RGB indicator settings provided.');
  return request(11, 8, new Uint8Array(payload));
}
