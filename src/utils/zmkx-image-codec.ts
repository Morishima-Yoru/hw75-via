import {DynamicFailure} from './dynamic-failure';
import {FRAME_BYTES} from './hw75-constants';
import {
  appendBytesField,
  appendUintField,
  replyPayload,
  request,
  uintField,
} from './zmkx-wire';

function imageRequest(id: number, bits: Uint8Array) {
  if (bits.length !== FRAME_BYTES) throw new Error('Invalid image size.');
  const image: number[] = [];
  appendUintField(image, 1, id);
  // Retain the web client's deprecated bits_length (field 2) for compatibility.
  appendUintField(image, 2, bits.length);
  appendBytesField(image, 3, bits);
  return request(7, 5, new Uint8Array(image));
}

function checkImageReply(body: Uint8Array, id: number) {
  const image = replyPayload(body, 7, 7);
  if (uintField(image, 1, true) !== id) {
    throw new DynamicFailure('invalidReply', 'The image ID did not match.');
  }
  return id;
}

export const imageCodec = {
  request: imageRequest,
  checkReply: checkImageReply,
};
