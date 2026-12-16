export const WIDTH = 128;
export const HEIGHT = 296;
export const FRAME_BYTES = (WIDTH * HEIGHT) / 8;

export async function loadImage(file: File) {
  const header = new DataView(await file.slice(0, 8).arrayBuffer());
  const png =
    header.byteLength === 8 &&
    header.getUint32(0) === 0x89504e47 &&
    header.getUint32(4) === 0x0d0a1a0a;
  const jpeg =
    header.byteLength >= 3 &&
    header.getUint16(0) === 0xffd8 &&
    header.getUint8(2) === 0xff;
  if (!png && !jpeg) throw new Error('Expected a PNG or JPEG image.');

  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d')!;
    const scale = Math.min(WIDTH / bitmap.width, HEIGHT / bitmap.height);
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.drawImage(bitmap, (WIDTH - w) >> 1, (HEIGHT - h) >> 1, w, h);
    return ctx.getImageData(0, 0, WIDTH, HEIGHT).data;
  } finally {
    bitmap.close();
  }
}

export function monochrome(
  source: Uint8ClampedArray,
  threshold: number,
  invert: boolean,
) {
  if (source.length !== WIDTH * HEIGHT * 4)
    throw new Error('Invalid image size.');
  const pixels = new Uint8ClampedArray(source.length);
  const bits = new Uint8Array(FRAME_BYTES);
  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    const p = i * 4;
    const luma = 299 * source[p] + 587 * source[p + 1] + 114 * source[p + 2];
    const white = luma >= threshold * 1000 !== invert;
    pixels[p] = pixels[p + 1] = pixels[p + 2] = white ? 255 : 0;
    pixels[p + 3] = 255;
    // The first pixel of each row is the high bit; a set bit is white.
    if (white) bits[i >> 3] |= 0x80 >> (i & 7);
  }
  return {pixels, bits};
}
