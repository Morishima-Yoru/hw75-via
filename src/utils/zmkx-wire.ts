// ZMKX proto2 over delimited protobuf messages and 63-byte HID reports.
import {DynamicFailure, INVALID_REPLY} from './dynamic-failure';

export {INVALID_REPLY};

export const REPORT_ID = 1;
export const REPORT_BYTES = 63;
const PAYLOAD = REPORT_BYTES - 1;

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
  throw new DynamicFailure('invalidReply');
}

export function replyBuffer() {
  // Firmware TX is limited to 4096 bytes and does not append an empty EOF.
  const data = new Uint8Array(4096);
  let used = 0;
  return (report: DataView) => {
    if (report.byteLength !== REPORT_BYTES)
      throw new DynamicFailure('invalidReply');
    const count = report.getUint8(0);
    if (!count || count > PAYLOAD || used + count > data.length) {
      throw new DynamicFailure('invalidReply');
    }
    data.set(new Uint8Array(report.buffer, report.byteOffset + 1, count), used);
    used += count;
    const [length, start] = readUint(data.subarray(0, used), 0);
    const end = start + length;
    if (used === end) return data.subarray(start, end);
    if (used > end || end > data.length || count < PAYLOAD) {
      throw new DynamicFailure('invalidReply');
    }
  };
}

export type WireField = {
  id: number;
  wire: number;
  value: number | Uint8Array;
};

export function parseFields(data: Uint8Array): WireField[] {
  const values: WireField[] = [];
  let pos = 0;
  while (pos < data.length) {
    const [key, start] = readUint(data, pos);
    const id = Math.floor(key / 8);
    const wire = key & 7;
    if (!id) throw new DynamicFailure('invalidReply');
    let value: number | Uint8Array;
    let next: number;
    if (wire === 0) {
      [value, next] = readUint(data, start);
    } else if (wire === 1) {
      if (start + 8 > data.length) throw new DynamicFailure('invalidReply');
      value = data.slice(start, start + 8);
      next = start + 8;
    } else if (wire === 2) {
      const [length, offset] = readUint(data, start);
      if (offset + length > data.length)
        throw new DynamicFailure('invalidReply');
      value = data.subarray(offset, offset + length);
      next = offset + length;
    } else if (wire === 5) {
      if (start + 4 > data.length) throw new DynamicFailure('invalidReply');
      value = data.slice(start, start + 4);
      next = start + 4;
    } else {
      throw new DynamicFailure('invalidReply');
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
  if (matches.length > 1) throw new DynamicFailure('invalidReply');
  if (!matches.length) {
    if (required) throw new DynamicFailure('invalidReply');
    return undefined;
  }
  if (matches[0].wire !== wire) throw new DynamicFailure('invalidReply');
  return matches[0];
}

export function bytesField(fields: WireField[], id: number, required: boolean) {
  const value = singleField(fields, id, 2, required)?.value;
  if (value === undefined) return undefined;
  if (!(value instanceof Uint8Array)) throw new DynamicFailure('invalidReply');
  return value;
}

export function uintField(fields: WireField[], id: number, required: boolean) {
  const value = singleField(fields, id, 0, required)?.value;
  if (value === undefined) return undefined;
  if (typeof value !== 'number') throw new DynamicFailure('invalidReply');
  return value;
}

export function uintListField(fields: WireField[], id: number) {
  const matches = fields.filter((field) => field.id === id);
  if (!matches.length) return undefined;
  const values: number[] = [];
  for (const field of matches) {
    if (field.wire === 0) {
      if (typeof field.value !== 'number')
        throw new DynamicFailure('invalidReply');
      values.push(field.value);
    } else if (field.wire === 2) {
      if (!(field.value instanceof Uint8Array))
        throw new DynamicFailure('invalidReply');
      let pos = 0;
      while (pos < field.value.length) {
        const [value, next] = readUint(field.value, pos);
        values.push(value);
        pos = next;
      }
    } else {
      throw new DynamicFailure('invalidReply');
    }
  }
  return values;
}

export function boolField(fields: WireField[], id: number, required: boolean) {
  const value = uintField(fields, id, required);
  if (value === undefined) return undefined;
  if (value !== 0 && value !== 1) throw new DynamicFailure('invalidReply');
  return value === 1;
}

export function floatField(fields: WireField[], id: number, required: boolean) {
  const value = singleField(fields, id, 5, required)?.value;
  if (value === undefined) return undefined;
  if (!(value instanceof Uint8Array) || value.length !== 4) {
    throw new DynamicFailure('invalidReply');
  }
  const number = new DataView(
    value.buffer,
    value.byteOffset,
    value.byteLength,
  ).getFloat32(0, true);
  if (!Number.isFinite(number)) throw new DynamicFailure('invalidReply');
  return number;
}

export function enumField<T extends number>(
  fields: WireField[],
  id: number,
  allowed: readonly T[],
  required: boolean,
) {
  const value = uintField(fields, id, required);
  if (value === undefined) return undefined;
  if (!allowed.includes(value as T)) throw new DynamicFailure('invalidReply');
  return value as T;
}

const decoder = new TextDecoder('utf-8', {fatal: true});

export function textField(fields: WireField[], id: number, required: boolean) {
  const value = bytesField(fields, id, required);
  if (value === undefined) return undefined;
  try {
    return decoder.decode(value);
  } catch {
    throw new DynamicFailure('invalidReply');
  }
}

export function replyPayload(body: Uint8Array, action: number, tag: number) {
  const reply = parseFields(body);
  const actionField = singleField(reply, 1, 0, true);
  const payload = singleField(reply, tag, 2, true);
  if (actionField?.value !== action || reply.length !== 2) {
    throw new DynamicFailure('invalidReply');
  }
  if (!(payload?.value instanceof Uint8Array)) {
    throw new DynamicFailure('invalidReply');
  }
  return parseFields(payload.value);
}

function appendKey(target: number[], id: number, wire: number) {
  if (!Number.isInteger(id) || id < 1 || id > 0x1fffffff) {
    throw new Error('Invalid protobuf field.');
  }
  target.push(...varint(id * 8 + wire));
}

export function appendUintField(target: number[], id: number, value: number) {
  appendKey(target, id, 0);
  target.push(...varint(value));
}

export function appendBoolField(target: number[], id: number, value: boolean) {
  if (typeof value !== 'boolean') throw new Error('Invalid boolean value.');
  appendUintField(target, id, value ? 1 : 0);
}

export function appendBytesField(
  target: number[],
  id: number,
  value: Uint8Array,
) {
  appendKey(target, id, 2);
  target.push(...varint(value.length), ...value);
}

export function appendFloatField(target: number[], id: number, value: number) {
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

export function assertEnum<T extends number>(
  value: unknown,
  allowed: readonly T[],
  label: string,
): asserts value is T {
  if (!allowed.includes(value as T)) throw new Error(`Invalid ${label}.`);
}

function delimited(body: number[]) {
  return new Uint8Array([...varint(body.length), ...body]);
}

export function request(
  action: number,
  payloadField: number,
  payload: Uint8Array,
) {
  const body: number[] = [];
  appendUintField(body, 1, action);
  appendBytesField(body, payloadField, payload);
  return delimited(body);
}

export function getRequest(action: number) {
  return request(action, 2, new Uint8Array());
}
