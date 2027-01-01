import {expect, test} from 'bun:test';
import {
  einkStorageKey,
  EINK_LEGACY_GLOBAL_KEY,
  loadEinkMemory,
  saveEinkMemory,
  type EinkDeviceIdentity,
  type EinkStorage,
} from '../src/utils/eink-memory';
import {HEIGHT, WIDTH} from '../src/utils/hw75-constants';

class FakeStorage implements EinkStorage {
  readonly values = new Map<string, string>();
  failSet = false;

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string) {
    if (this.failSet) throw new Error('QuotaExceededError');
    this.values.set(key, value);
  }

  removeItem(key: string) {
    this.values.delete(key);
  }
}

const device: EinkDeviceIdentity = {
  productName: 'HW-75 Dynamic',
  vendorId: 0x1337,
  productId: 0x0113,
};

function pixels() {
  const value = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let index = 0; index < value.length; index++) value[index] = index % 251;
  return value;
}

test('builds stable per-device storage keys', () => {
  const key = einkStorageKey(device);
  expect(key).toBe(
    'hw75-dynamic:eink:1337:0113:HW-75%20Dynamic',
  );
  expect(
    einkStorageKey({...device, productId: 0x0114}),
  ).not.toBe(key);
  expect(
    einkStorageKey({...device, productName: 'Other'}),
  ).not.toBe(key);
  expect(
    einkStorageKey({vendorId: 0x1337, productId: 0x0113}),
  ).toContain('Device%201337%3A0113');
});

test('round-trips source pixels, options and ack', () => {
  const storage = new FakeStorage();
  const source = pixels();
  expect(
    saveEinkMemory(
      device,
      {
        source: {name: 'cat.png', pixels: source},
        options: {threshold: 201, invert: true, dither: true},
        ack: 42,
      },
      storage,
    ),
  ).toBe(true);

  const loaded = loadEinkMemory(device, storage);
  expect(loaded).toBeDefined();
  expect(loaded?.deviceName).toBe('HW-75 Dynamic');
  expect(loaded?.fileName).toBe('cat.png');
  expect(loaded?.source?.name).toBe('cat.png');
  expect(loaded?.source?.pixels).toEqual(source);
  expect(loaded?.options).toEqual({
    threshold: 201,
    invert: true,
    dither: true,
  });
  expect(loaded?.ack).toBe(42);
});

test('returns undefined for invalid or truncated payloads', () => {
  const storage = new FakeStorage();
  storage.values.set(einkStorageKey(device), '{bad json');
  expect(loadEinkMemory(device, storage)).toBeUndefined();

  storage.values.set(
    einkStorageKey(device),
    JSON.stringify({
      version: 1,
      deviceName: 'HW-75 Dynamic',
      fileName: 'broken.png',
      pixels: 'AAAA',
      threshold: 128,
      invert: false,
      dither: false,
    }),
  );
  const loaded = loadEinkMemory(device, storage);
  expect(loaded?.source).toBeUndefined();
  expect(loaded?.options).toEqual({
    threshold: 128,
    invert: false,
    dither: false,
  });
});

test('localStorage failures do not throw and report false', () => {
  const storage = new FakeStorage();
  storage.failSet = true;
  expect(
    saveEinkMemory(
      device,
      {
        source: {name: 'cat.png', pixels: pixels()},
        options: {threshold: 128, invert: false, dither: false},
      },
      storage,
    ),
  ).toBe(false);
});

test('migrates legacy prototype metadata to the per-device key', () => {
  const storage = new FakeStorage();
  const legacyKey = 'hw75-dynamic-prototype:eink:HW-75%20Dynamic';
  storage.values.set(
    legacyKey,
    JSON.stringify({
      deviceName: 'HW-75 Dynamic',
      fileName: 'old.png',
      threshold: 77,
      invert: true,
      dither: true,
    }),
  );

  const loaded = loadEinkMemory(device, storage);
  expect(loaded).toMatchObject({
    deviceName: 'HW-75 Dynamic',
    fileName: 'old.png',
    options: {threshold: 77, invert: true, dither: true},
  });
  expect(loaded?.source).toBeUndefined();
  expect(storage.getItem(legacyKey)).toBeNull();
  expect(storage.getItem(einkStorageKey(device))).not.toBeNull();
});

test('migrates the legacy global metadata key', () => {
  const storage = new FakeStorage();
  storage.values.set(
    EINK_LEGACY_GLOBAL_KEY,
    JSON.stringify({
      fileName: 'global.png',
      threshold: 99,
      invert: false,
      dither: true,
    }),
  );

  const loaded = loadEinkMemory(device, storage);
  expect(loaded).toMatchObject({
    fileName: 'global.png',
    options: {threshold: 99, invert: false, dither: true},
  });
  expect(storage.getItem(EINK_LEGACY_GLOBAL_KEY)).toBeNull();
});
