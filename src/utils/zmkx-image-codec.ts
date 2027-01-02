import {DynamicFailure} from './dynamic-failure';
import {FRAME_BYTES, HEIGHT, WIDTH} from './hw75-constants';
import type {EinkImageOptions, EinkState} from './zmkx-types';
import {
  appendBoolField,
  appendBytesField,
  appendUintField,
  boolField,
  bytesField,
  getRequest,
  replyPayload,
  request,
  uintField,
} from './zmkx-wire';

const EINK_GET_STATE = 16;
const EINK_STATE_REPLY = 13;

function imageRequest(
  id: number,
  bits: Uint8Array,
  options?: EinkImageOptions,
) {
  if (bits.length !== FRAME_BYTES) throw new Error('Invalid image size.');
  const image: number[] = [];
  appendUintField(image, 1, id);
  // Retain the web client's deprecated bits_length (field 2) for compatibility.
  appendUintField(image, 2, bits.length);
  appendBytesField(image, 3, bits);
  if (options !== undefined) {
    if (!options || typeof options !== 'object') {
      throw new Error('Invalid image options.');
    }
    if (options.threshold !== undefined) {
      if (
        !Number.isInteger(options.threshold) ||
        options.threshold < 0 ||
        options.threshold > 0xffff
      ) {
        throw new Error('Invalid image threshold.');
      }
      appendUintField(image, 9, options.threshold);
    }
    if (options.invert !== undefined) {
      appendBoolField(image, 10, options.invert);
    }
    if (options.dither !== undefined) {
      appendBoolField(image, 11, options.dither);
    }
  }
  return request(7, 5, new Uint8Array(image));
}

function checkImageReply(body: Uint8Array, id: number) {
  const image = replyPayload(body, 7, 7);
  if (uintField(image, 1, true) !== id) {
    throw new DynamicFailure('invalidReply', 'The image ID did not match.');
  }
  return id;
}

function getImageStateRequest() {
  return getRequest(EINK_GET_STATE);
}

function readImageStateReply(body: Uint8Array): EinkState {
  const fields = replyPayload(body, EINK_GET_STATE, EINK_STATE_REPLY);
  const present = boolField(fields, 1, true)!;
  if (!present) return {present: false};
  const id = uintField(fields, 2, true)!;
  const threshold = uintField(fields, 3, true)!;
  const invert = boolField(fields, 4, true)!;
  const dither = boolField(fields, 5, true)!;
  const width = uintField(fields, 6, true)!;
  const height = uintField(fields, 7, true)!;
  const bits = bytesField(fields, 8, true)!;
  if (
    threshold > 0xffff ||
    width !== WIDTH ||
    height !== HEIGHT ||
    bits.length !== FRAME_BYTES
  ) {
    throw new DynamicFailure('invalidReply');
  }
  return {
    present: true,
    id,
    threshold,
    invert,
    dither,
    width,
    height,
    bits,
  };
}

export const imageCodec = {
  request: imageRequest,
  checkReply: checkImageReply,
  getStateRequest: getImageStateRequest,
  readStateReply: readImageStateReply,
};
