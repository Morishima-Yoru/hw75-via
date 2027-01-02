import {expect, test} from 'bun:test';
import {frameFromBits, monochrome} from '../src/utils/eink-image';
import {einkRestoreFromState} from '../src/utils/eink-readback';
import {FRAME_BYTES, HEIGHT, WIDTH} from '../src/utils/hw75-constants';
import type {EinkState} from '../src/utils/zmkx';

function solidPixels(value: number) {
  const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let index = 0; index < pixels.length; index += 4) {
    pixels[index] = value;
    pixels[index + 1] = value;
    pixels[index + 2] = value;
    pixels[index + 3] = 255;
  }
  return pixels;
}

function deviceState(bits: Uint8Array, overrides: Partial<EinkState> = {}) {
  return {
    present: true,
    id: 5,
    threshold: 210,
    invert: false,
    dither: false,
    width: WIDTH,
    height: HEIGHT,
    bits,
    ...overrides,
  } as EinkState;
}

test('frameFromBits decodes MSB-first white pixels', () => {
  const bits = new Uint8Array(FRAME_BYTES);
  bits[0] = 0x80;
  const frame = frameFromBits(bits);
  expect([...frame.pixels.slice(0, 8)]).toEqual([
    255, 255, 255, 255, 0, 0, 0, 255,
  ]);
  expect(frame.bits).toEqual(bits);
  expect(() => frameFromBits(new Uint8Array(FRAME_BYTES - 1))).toThrow();
});

test('device readback restores a frame without a matching local source', () => {
  const bits = new Uint8Array(FRAME_BYTES);
  bits[17] = 0x81;
  const state = deviceState(bits, {threshold: 123, invert: true, dither: true});
  const restored = einkRestoreFromState(state);
  expect(restored).toEqual({
    frame: frameFromBits(bits),
    options: {threshold: 123, invert: true, dither: true},
    ack: 5,
  });
  expect('source' in restored!).toBe(false);
});

test('device readback attaches a local source only when it renders the same bits', () => {
  const sourcePixels = solidPixels(210);
  const pixels = solidPixels(40);
  pixels[0] = 210;
  const bits = monochrome(sourcePixels, 210, false, false).bits;
  const memory = {
    source: {name: 'cat.png', pixels: sourcePixels},
    options: {threshold: 90, invert: true, dither: false},
  };
  const matched = einkRestoreFromState(deviceState(bits), memory);
  expect(matched).toEqual({
    source: memory.source,
    options: {threshold: 210, invert: false, dither: false},
    ack: 5,
  });

  const differentBits = monochrome(pixels, 210, false, false).bits;
  const mismatched = einkRestoreFromState(deviceState(differentBits), memory);
  expect('source' in mismatched!).toBe(false);
  expect(mismatched).toEqual({
    frame: frameFromBits(differentBits),
    options: {threshold: 210, invert: false, dither: false},
    ack: 5,
  });
});

test('empty device falls back to local memory without claiming an upload ack', () => {
  const source = {name: 'draft.png', pixels: solidPixels(80)};
  expect(einkRestoreFromState({present: false})).toBeUndefined();
  const restored = einkRestoreFromState(
    {present: false},
    {source, options: {threshold: 77, invert: true, dither: true}},
  );
  expect(restored).toEqual({
    source,
    options: {threshold: 77, invert: true, dither: true},
  });
  expect('ack' in restored!).toBe(false);
});
