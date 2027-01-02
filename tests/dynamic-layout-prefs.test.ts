import {expect, test} from 'bun:test';
import {
  DYNAMIC_DEFAULT_SPLIT_RATIO,
  DYNAMIC_SPLIT_RATIO_KEY,
  clampSplitRatio,
  loadSplitRatio,
  saveSplitRatio,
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

test('uses the default split ratio when no valid value is stored', () => {
  const storage = new FakeStorage();
  expect(loadSplitRatio(storage)).toBe(DYNAMIC_DEFAULT_SPLIT_RATIO);

  for (const raw of ['', '   ', 'abc', 'NaN', 'Infinity']) {
    storage.values.set(DYNAMIC_SPLIT_RATIO_KEY, raw);
    expect(loadSplitRatio(storage)).toBe(DYNAMIC_DEFAULT_SPLIT_RATIO);
  }

  expect(loadSplitRatio(undefined)).toBe(DYNAMIC_DEFAULT_SPLIT_RATIO);
});

test('round-trips a saved split ratio', () => {
  const storage = new FakeStorage();
  saveSplitRatio(0.67, storage);
  expect(storage.values.get(DYNAMIC_SPLIT_RATIO_KEY)).toBe('0.67');
  expect(loadSplitRatio(storage)).toBe(0.67);
});

test('clamps saved ratios to the supported range', () => {
  const storage = new FakeStorage();
  storage.values.set(DYNAMIC_SPLIT_RATIO_KEY, '0.1');
  expect(loadSplitRatio(storage)).toBe(0.25);
  storage.values.set(DYNAMIC_SPLIT_RATIO_KEY, '0.95');
  expect(loadSplitRatio(storage)).toBe(0.8);

  saveSplitRatio(0.95, storage);
  expect(storage.values.get(DYNAMIC_SPLIT_RATIO_KEY)).toBe('0.8');
  saveSplitRatio(-1, storage);
  expect(storage.values.get(DYNAMIC_SPLIT_RATIO_KEY)).toBe('0.25');
});

test('clamps ratio to keep minimum controls and stage widths', () => {
  expect(clampSplitRatio(0.8, 1000)).toBeCloseTo(0.66);
  expect(clampSplitRatio(0.1, 1000)).toBeCloseTo(0.34);
  expect(clampSplitRatio(0.6, 1000)).toBeCloseTo(0.6);
  expect(clampSplitRatio(1.2, 0)).toBe(0.8);
  expect(clampSplitRatio(-1, 0)).toBe(0.25);
});

test('ignores non-finite saves and storage failures', () => {
  const storage = new FakeStorage();
  saveSplitRatio(Number.NaN, storage);
  saveSplitRatio(Number.POSITIVE_INFINITY, storage);
  expect(storage.values.size).toBe(0);

  storage.values.set(DYNAMIC_SPLIT_RATIO_KEY, '0.65');
  storage.failGet = true;
  expect(loadSplitRatio(storage)).toBe(DYNAMIC_DEFAULT_SPLIT_RATIO);

  storage.failGet = false;
  storage.failSet = true;
  expect(() => saveSplitRatio(0.7, storage)).not.toThrow();
});
