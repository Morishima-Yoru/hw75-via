export function pbVarint(value: number) {
  const bytes: number[] = [];
  while (value >= 128) {
    bytes.push((value % 128) | 0x80);
    value = Math.floor(value / 128);
  }
  bytes.push(value);
  return bytes;
}

export function pbUint(field: number, value: number) {
  return [...pbVarint(field * 8), ...pbVarint(value)];
}

export function pbBool(field: number, value: boolean) {
  return pbUint(field, value ? 1 : 0);
}

export function pbBytes(field: number, value: Iterable<number>) {
  const bytes = Array.from(value);
  return [...pbVarint(field * 8 + 2), ...pbVarint(bytes.length), ...bytes];
}

export function pbText(field: number, value: string) {
  return pbBytes(field, new TextEncoder().encode(value));
}

export function pbFloat(field: number, value: number) {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setFloat32(0, value, true);
  return [...pbVarint(field * 8 + 5), ...bytes];
}

export function pbDelimited(fields: Iterable<number>) {
  const list = [...fields];
  return [...pbVarint(list.length), ...list];
}

export function replyBody(
  action: number,
  tag: number,
  fields: Iterable<number>,
) {
  return [...pbUint(1, action), ...pbBytes(tag, fields)];
}

export function replyMessage(
  action: number,
  tag: number,
  fields: Iterable<number>,
) {
  return pbDelimited(replyBody(action, tag, fields));
}
