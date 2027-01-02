import {FRAME_BYTES, HEIGHT, WIDTH} from './hw75-constants';

export const EINK_DECODE_ERROR =
  'Cannot read this image. Choose a valid PNG or JPG.';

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
  if (!png && !jpeg) throw new Error(EINK_DECODE_ERROR);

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

export function frameFromBits(bits: Uint8Array) {
  if (bits.length !== FRAME_BYTES) throw new Error('Invalid frame bits.');
  const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    const white = (bits[i >> 3] & (0x80 >> (i & 7))) !== 0;
    const p = i * 4;
    pixels[p] = pixels[p + 1] = pixels[p + 2] = white ? 255 : 0;
    pixels[p + 3] = 255;
  }
  return {pixels, bits: new Uint8Array(bits)};
}

export function monochrome(
  source: Uint8ClampedArray,
  threshold: number,
  invert: boolean,
  dither = false,
) {
  if (source.length !== WIDTH * HEIGHT * 4)
    throw new Error('Invalid image size.');
  const pixels = new Uint8ClampedArray(source.length);
  const bits = new Uint8Array(FRAME_BYTES);
  const put = (i: number, white: boolean) => {
    const p = i * 4;
    pixels[p] = pixels[p + 1] = pixels[p + 2] = white ? 255 : 0;
    pixels[p + 3] = 255;
    // The first pixel of each row is the high bit; a set bit is white.
    if (white) bits[i >> 3] |= 0x80 >> (i & 7);
  };
  if (!dither) {
    for (let i = 0; i < WIDTH * HEIGHT; i++) {
      const p = i * 4;
      const luma = 299 * source[p] + 587 * source[p + 1] + 114 * source[p + 2];
      put(i, luma >= threshold * 1000 !== invert);
    }
    return {pixels, bits};
  }
  const gray = new Float32Array(WIDTH * HEIGHT);
  for (let i = 0; i < gray.length; i++) {
    const p = i * 4;
    gray[i] =
      (299 * source[p] + 587 * source[p + 1] + 114 * source[p + 2]) / 1000;
  }
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const i = y * WIDTH + x;
      const old = gray[i];
      const white = old >= threshold;
      const error = old - (white ? 255 : 0);
      if (x + 1 < WIDTH) gray[i + 1] += (error * 7) / 16;
      if (y + 1 < HEIGHT) {
        if (x > 0) gray[i + WIDTH - 1] += (error * 3) / 16;
        gray[i + WIDTH] += (error * 5) / 16;
        if (x + 1 < WIDTH) gray[i + WIDTH + 1] += error / 16;
      }
      put(i, white !== invert);
    }
  }
  return {pixels, bits};
}
