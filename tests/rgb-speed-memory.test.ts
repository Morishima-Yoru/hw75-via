import {expect, test} from 'bun:test';
import {
  loadRgbSpeed,
  rgbSpeedStorageKey,
  RGB_SPEED_STORAGE_PREFIX,
  saveRgbSpeed,
  type RgbSpeedStorage,
} from '../src/utils/rgb-speed-memory';
import {RGB_SPEED_LIMITS} from '../src/utils/rgb-domain';

class FakeStorage implements RgbSpeedStorage {
  readonly values = new Map<string, string>();
  failGet = false;
  failSet = false;

  getItem(key: string) {
    if (this.failGet) throw new Error('SecurityError');
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string) {
    if (this.failSet) throw new Error('QuotaExceededError');
    this.values.set(key, value);
  }
}

const device = {
  productName: 'HW-75 Dynamic',
  vendorId: 0x1d50,
  productId: 0x615e,
};

test('builds stable per-device RGB speed keys', () => {
  const key = rgbSpeedStorageKey(device);
  expect(key).toBe(
    `${RGB_SPEED_STORAGE_PREFIX}:1d50:615e:HW-75%20Dynamic`,
  );
  expect(rgbSpeedStorageKey({...device, productId: 0x615f})).not.toBe(key);
  expect(rgbSpeedStorageKey({...device, productName: 'Other'})).not.toBe(key);
  expect(rgbSpeedStorageKey({vendorId: 0x1d50, productId: 0x615e})).toContain(
    'Device%201d50%3A615e',
  );
});

test('defaults missing or invalid stored RGB speed', () => {
  const storage = new FakeStorage();
  expect(loadRgbSpeed(device, storage)).toBe(RGB_SPEED_LIMITS.default);

  for (const raw of ['', '  ', 'abc', 'NaN', 'Infinity']) {
    storage.values.set(rgbSpeedStorageKey(device), raw);
    expect(loadRgbSpeed(device, storage)).toBe(RGB_SPEED_LIMITS.default);
  }

  expect(loadRgbSpeed(device, undefined)).toBe(RGB_SPEED_LIMITS.default);
});

test('round-trips and clamps stored RGB speed', () => {
  const storage = new FakeStorage();
  saveRgbSpeed(device, 5, storage);
  expect(storage.values.get(rgbSpeedStorageKey(device))).toBe('5');
  expect(loadRgbSpeed(device, storage)).toBe(5);

  storage.values.set(rgbSpeedStorageKey(device), '0');
  expect(loadRgbSpeed(device, storage)).toBe(RGB_SPEED_LIMITS.min);
  storage.values.set(rgbSpeedStorageKey(device), '99');
  expect(loadRgbSpeed(device, storage)).toBe(RGB_SPEED_LIMITS.max);

  saveRgbSpeed(device, 0, storage);
  expect(storage.values.get(rgbSpeedStorageKey(device))).toBe('1');
});

test('ignores invalid saves and storage failures', () => {
  const storage = new FakeStorage();
  saveRgbSpeed(device, Number.NaN, storage);
  saveRgbSpeed(device, Number.POSITIVE_INFINITY, storage);
  expect(storage.values.size).toBe(0);

  storage.values.set(rgbSpeedStorageKey(device), '4');
  storage.failGet = true;
  expect(loadRgbSpeed(device, storage)).toBe(RGB_SPEED_LIMITS.default);

  storage.failGet = false;
  storage.failSet = true;
  expect(() => saveRgbSpeed(device, 2, storage)).not.toThrow();
});
