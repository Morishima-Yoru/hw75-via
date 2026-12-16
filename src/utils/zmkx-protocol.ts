import {FRAME_BYTES} from './eink-image';

// ZMKX proto2: only VERSION (with an empty Nop) and full-frame EINK_SET_IMAGE.
export const VERSION_REQUEST = Uint8Array.of(4, 0x08, 1, 0x12, 0);
export const REPORT_ID = 1;
export const REPORT_BYTES = 63;
const PAYLOAD = REPORT_BYTES - 1;
export const INVALID_REPLY = 'Invalid reply from HW-75 Dynamic.';

function varint(value: number) {
  const bytes = [];
  while (value >= 128) {
    bytes.push(0x80 | (value & 0x7f));
    value >>>= 7;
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

// These replies contain only singular uint32/bool and length-delimited fields.
function fields(data: Uint8Array) {
  const values = new Map<number, number | Uint8Array>();
  let pos = 0;
  while (pos < data.length) {
    const [key, offset] = readUint(data, pos);
    const field = key >>> 3;
    const [value, next] = readUint(data, offset);
    if (!field || values.has(field)) throw new Error(INVALID_REPLY);
    if ((key & 7) === 0) {
      values.set(field, value);
      pos = next;
    } else if ((key & 7) === 2 && next + value <= data.length) {
      values.set(field, data.subarray(next, next + value));
      pos = next + value;
    } else {
      throw new Error(INVALID_REPLY);
    }
  }
  return values;
}

function bytes(value: number | Uint8Array | undefined) {
  if (!(value instanceof Uint8Array)) throw new Error(INVALID_REPLY);
  return value;
}

function payload(body: Uint8Array, action: number, tag: number) {
  const reply = fields(body);
  if (reply.size !== 2 || reply.get(1) !== action)
    throw new Error(INVALID_REPLY);
  return fields(bytes(reply.get(tag)));
}

export function readVersion(body: Uint8Array) {
  const version = payload(body, 1, 3);
  const features = version.get(4);
  if (!features || fields(bytes(features)).get(2) !== 1) {
    throw new Error('Firmware did not report E-Ink support.');
  }
  const decoder = new TextDecoder('utf-8', {fatal: true});
  const text = (tag: number) => {
    const value = decoder.decode(bytes(version.get(tag))).trim();
    if (!value) throw new Error(INVALID_REPLY);
    return value;
  };
  return {zephyr: text(1), zmk: text(2), app: text(3)};
}

export function checkImageReply(body: Uint8Array, id: number) {
  if (payload(body, 7, 7).get(1) !== id) {
    throw new Error('The image ID did not match.');
  }
  return id;
}
