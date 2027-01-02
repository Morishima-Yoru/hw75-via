import {expect, test} from 'bun:test';
import {
  DYNAMIC_DEFAULT_SPLIT_RATIO,
  DYNAMIC_MAX_CONTROLS_WIDTH,
  DYNAMIC_MIN_CONTROLS_WIDTH,
  DYNAMIC_SPLIT_WIDTH_KEY,
  clampControlsWidth,
  defaultControlsWidth,
  loadControlsWidth,
  maxControlsWidthFor,
  saveControlsWidth,
  type LayoutPrefsStorage,
} from '../src/utils/dynamic-layout-prefs';

class FakeStorage implements LayoutPrefsStorage {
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

test('has no saved width when storage is empty or invalid', () => {
  const storage = new FakeStorage();
  expect(loadControlsWidth(storage)).toBeNull();

  for (const raw of ['', '   ', 'abc', 'NaN', 'Infinity']) {
    storage.values.set(DYNAMIC_SPLIT_WIDTH_KEY, raw);
    expect(loadControlsWidth(storage)).toBeNull();
  }

  expect(loadControlsWidth(undefined)).toBeNull();
});

test('round-trips a saved controls width', () => {
  const storage = new FakeStorage();
  saveControlsWidth(664, storage);
  expect(storage.values.get(DYNAMIC_SPLIT_WIDTH_KEY)).toBe('664');
  expect(loadControlsWidth(storage)).toBe(664);
});

test('clamps saved widths to the supported range', () => {
  const storage = new FakeStorage();
  storage.values.set(DYNAMIC_SPLIT_WIDTH_KEY, '100');
  expect(loadControlsWidth(storage)).toBe(DYNAMIC_MIN_CONTROLS_WIDTH);
  storage.values.set(DYNAMIC_SPLIT_WIDTH_KEY, '5000');
  expect(loadControlsWidth(storage)).toBe(DYNAMIC_MAX_CONTROLS_WIDTH);

  saveControlsWidth(5000, storage);
  expect(storage.values.get(DYNAMIC_SPLIT_WIDTH_KEY)).toBe(String(DYNAMIC_MAX_CONTROLS_WIDTH));
  saveControlsWidth(-1, storage);
  expect(storage.values.get(DYNAMIC_SPLIT_WIDTH_KEY)).toBe(String(DYNAMIC_MIN_CONTROLS_WIDTH));
});

test('keeps widths readable and the diagram pane usable', () => {
  expect(clampControlsWidth(664, 2602)).toBe(664);
  expect(clampControlsWidth(2088, 2602)).toBe(DYNAMIC_MAX_CONTROLS_WIDTH);
  expect(clampControlsWidth(3000, 5000)).toBe(DYNAMIC_MAX_CONTROLS_WIDTH);
  expect(clampControlsWidth(900, 1000)).toBe(660);
  expect(clampControlsWidth(100, 1000)).toBe(DYNAMIC_MIN_CONTROLS_WIDTH);
  expect(clampControlsWidth(664, 0)).toBe(664);
  expect(maxControlsWidthFor(0)).toBe(DYNAMIC_MAX_CONTROLS_WIDTH);
  expect(maxControlsWidthFor(2602)).toBe(DYNAMIC_MAX_CONTROLS_WIDTH);
  expect(maxControlsWidthFor(1000)).toBe(660);
  expect(maxControlsWidthFor(500)).toBe(DYNAMIC_MIN_CONTROLS_WIDTH);
  expect(defaultControlsWidth(1267)).toBeCloseTo(1267 * DYNAMIC_DEFAULT_SPLIT_RATIO);
  expect(defaultControlsWidth(2602)).toBe(DYNAMIC_MAX_CONTROLS_WIDTH);
});

test('ignores non-finite saves and storage failures', () => {
  const storage = new FakeStorage();
  saveControlsWidth(Number.NaN, storage);
  saveControlsWidth(Number.POSITIVE_INFINITY, storage);
  expect(storage.values.size).toBe(0);

  storage.values.set(DYNAMIC_SPLIT_WIDTH_KEY, '664');
  storage.failGet = true;
  expect(loadControlsWidth(storage)).toBeNull();

  storage.failGet = false;
  storage.failSet = true;
  expect(() => saveControlsWidth(700, storage)).not.toThrow();
});
