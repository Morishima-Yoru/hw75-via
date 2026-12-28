const SUPPORTED_CONSUMER_CODES = new Set([
  0xa5, 0xa6, 0xa8, 0xa9, 0xaa, 0xab, 0xac, 0xad, 0xae, 0xb0, 0xbb, 0xbc, 0xbd,
  0xbe,
]);

export function isKeybindKeycode(code: number) {
  if (!Number.isInteger(code) || code < 0 || code > 0x1fff) return false;
  if (code === 0) return true;
  const base = code & 0xff;
  if ((base >= 0x04 && base <= 0xa4) || (base >= 0xe0 && base <= 0xe7)) {
    return true;
  }
  return SUPPORTED_CONSUMER_CODES.has(base);
}
