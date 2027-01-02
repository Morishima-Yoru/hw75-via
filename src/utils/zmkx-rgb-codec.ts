import {DynamicFailure} from './dynamic-failure';
import {
  isValidIndicatorBrightness,
  isValidIndicatorHue,
  isValidIndicatorSaturation,
  isValidRgbSpeed,
} from './zmkx-schema';
import {
  RGB_COMMANDS,
  RGB_EFFECTS,
  type RgbColor,
  type RgbCommand,
  type RgbIndicator,
  type RgbState,
} from './zmkx-types';
import {
  appendBoolField,
  appendBytesField,
  appendUintField,
  assertEnum,
  boolField,
  bytesField,
  enumField,
  getRequest,
  parseFields,
  replyPayload,
  request,
  uintField,
  type WireField,
} from './zmkx-wire';

function rgbControlRequest(command: RgbCommand) {
  assertEnum(command, RGB_COMMANDS, 'RGB command');
  const payload: number[] = [];
  appendUintField(payload, 1, command);
  return request(5, 4, new Uint8Array(payload));
}

function getRgbStateRequest() {
  return getRequest(6);
}

function setRgbStateRequest(state: RgbState) {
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
  if (state.speed !== undefined) {
    if (!isValidRgbSpeed(state.speed)) {
      throw new Error('Invalid RGB speed.');
    }
    appendUintField(payload, 4, state.speed);
  }
  return request(8, 7, new Uint8Array(payload));
}

function getRgbIndicatorRequest() {
  return getRequest(10);
}

function setRgbIndicatorRequest(indicator: RgbIndicator) {
  if (!indicator || typeof indicator !== 'object') {
    throw new Error('Invalid RGB indicator.');
  }
  const payload: number[] = [];
  if (indicator.enable !== undefined) {
    appendBoolField(payload, 1, indicator.enable);
  }
  if (indicator.brightness !== undefined) {
    if (!isValidIndicatorBrightness(indicator.brightness)) {
      throw new Error('Invalid RGB indicator brightness.');
    }
    appendUintField(payload, 2, indicator.brightness);
  }
  if (indicator.hue !== undefined) {
    if (!isValidIndicatorHue(indicator.hue)) {
      throw new Error('Invalid RGB indicator hue.');
    }
    appendUintField(payload, 4, indicator.hue);
  }
  if (indicator.saturation !== undefined) {
    if (!isValidIndicatorSaturation(indicator.saturation)) {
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
  const speed = uintField(fields, 4, false);
  if (speed !== undefined && !isValidRgbSpeed(speed)) {
    throw new DynamicFailure('invalidReply');
  }
  return {
    on: boolField(fields, 1, true)!,
    ...(color !== undefined ? {color} : {}),
    ...(effect !== undefined ? {effect} : {}),
    ...(speed !== undefined ? {speed} : {}),
  };
}

function readRgbControlReply(body: Uint8Array): RgbState {
  return readRgbState(replyPayload(body, 5, 6));
}

function readRgbStateReply(body: Uint8Array): RgbState {
  return readRgbState(replyPayload(body, 6, 6));
}

function readRgbSetStateReply(body: Uint8Array): RgbState {
  return readRgbState(replyPayload(body, 8, 6));
}

function readRgbIndicator(fields: WireField[]): RgbIndicator {
  const enable = boolField(fields, 1, false);
  const brightness = uintField(fields, 2, false);
  const hue = uintField(fields, 4, false);
  const saturation = uintField(fields, 5, false);
  const effect = enumField(fields, 6, RGB_EFFECTS, false);
  if (brightness !== undefined && !isValidIndicatorBrightness(brightness)) {
    throw new DynamicFailure('invalidReply');
  }
  if (hue !== undefined && !isValidIndicatorHue(hue)) {
    throw new DynamicFailure('invalidReply');
  }
  if (saturation !== undefined && !isValidIndicatorSaturation(saturation)) {
    throw new DynamicFailure('invalidReply');
  }
  return {
    ...(enable !== undefined ? {enable} : {}),
    ...(brightness !== undefined ? {brightness} : {}),
    ...(hue !== undefined ? {hue} : {}),
    ...(saturation !== undefined ? {saturation} : {}),
    ...(effect !== undefined ? {effect} : {}),
  };
}

function readRgbIndicatorReply(body: Uint8Array): RgbIndicator {
  return readRgbIndicator(replyPayload(body, 10, 9));
}

function readRgbSetIndicatorReply(body: Uint8Array): RgbIndicator {
  return readRgbIndicator(replyPayload(body, 11, 9));
}

export const rgbCodec = {
  getStateRequest: getRgbStateRequest,
  readStateReply: readRgbStateReply,
  setStateRequest: setRgbStateRequest,
  readSetStateReply: readRgbSetStateReply,
  controlRequest: rgbControlRequest,
  readControlReply: readRgbControlReply,
  getIndicatorRequest: getRgbIndicatorRequest,
  readIndicatorReply: readRgbIndicatorReply,
  setIndicatorRequest: setRgbIndicatorRequest,
  readSetIndicatorReply: readRgbSetIndicatorReply,
};
