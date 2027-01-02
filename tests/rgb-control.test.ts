import {expect, test} from 'bun:test';
import {createRgbSpeedControl} from '../src/utils/rgb-control';
import {RGB_COMMAND_IDS, RGB_SPEED_LIMITS} from '../src/utils/rgb-domain';
import {
  rgbSpeedStorageKey,
  type RgbSpeedStorage,
} from '../src/utils/rgb-speed-memory';
import type {RgbCommand} from '../src/utils/zmkx';

class FakeStorage implements RgbSpeedStorage {
  readonly values = new Map<string, string>();
  readonly events: string[] = [];
  failGet = false;
  failSet = false;
  setCalls = 0;

  getItem(key: string) {
    if (this.failGet) throw new Error('SecurityError');
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string) {
    this.setCalls += 1;
    this.events.push(`save:${value}`);
    if (this.failSet) throw new Error('QuotaExceededError');
    this.values.set(key, value);
  }
}

const device = {
  productName: 'HW-75 Dynamic',
  vendorId: 0x1d50,
  productId: 0x615e,
};

function createControl(
  storage = new FakeStorage(),
  commands: RgbCommand[] = [],
) {
  const {events} = storage;
  const store = createRgbSpeedControl({
    identity: device,
    control: (command) => {
      commands.push(command);
      events.push(`command:${command}`);
    },
    storage,
  });
  return {store, storage, commands, events};
}

test('starts from remembered speed with defaults for missing or invalid storage', () => {
  const storage = new FakeStorage();
  expect(createControl(storage).store.getSnapshot()).toBe(
    RGB_SPEED_LIMITS.default,
  );

  storage.values.set(rgbSpeedStorageKey(device), '4');
  expect(createControl(storage).store.getSnapshot()).toBe(4);

  storage.values.set(rgbSpeedStorageKey(device), '99');
  expect(createControl(storage).store.getSnapshot()).toBe(RGB_SPEED_LIMITS.max);

  storage.values.set(rgbSpeedStorageKey(device), '0');
  expect(createControl(storage).store.getSnapshot()).toBe(RGB_SPEED_LIMITS.min);

  for (const raw of ['', 'abc', 'NaN', 'Infinity']) {
    storage.values.set(rgbSpeedStorageKey(device), raw);
    expect(createControl(storage).store.getSnapshot()).toBe(
      RGB_SPEED_LIMITS.default,
    );
  }
});

test('clamps speed changes and ignores no-op sets without saving or notifying', () => {
  const {store, storage, commands} = createControl();
  const snapshots: number[] = [];
  const unsubscribe = store.subscribe(() =>
    snapshots.push(store.getSnapshot()),
  );

  store.set(RGB_SPEED_LIMITS.default);
  expect(snapshots).toEqual([]);
  expect(storage.setCalls).toBe(0);
  expect(commands).toEqual([]);

  store.set(99);
  expect(store.getSnapshot()).toBe(RGB_SPEED_LIMITS.max);
  expect(snapshots).toEqual([RGB_SPEED_LIMITS.max]);
  expect(storage.values.get(rgbSpeedStorageKey(device))).toBe('5');
  expect(storage.setCalls).toBe(1);

  store.set(99);
  expect(snapshots).toEqual([RGB_SPEED_LIMITS.max]);
  expect(storage.setCalls).toBe(1);

  store.set(2.6);
  expect(store.getSnapshot()).toBe(3);
  store.set(0);
  expect(store.getSnapshot()).toBe(RGB_SPEED_LIMITS.min);
  expect(snapshots).toEqual([5, 3, 1]);
  expect(storage.values.get(rgbSpeedStorageKey(device))).toBe('1');

  unsubscribe();
  store.set(5);
  expect(snapshots).toEqual([5, 3, 1]);
});

test('notifies, saves, then emits exact relative commands in order', () => {
  const {store, events} = createControl();
  store.subscribe(() => events.push('notify'));

  store.set(5);
  expect(events).toEqual([
    'notify',
    'save:5',
    `command:${RGB_COMMAND_IDS.speedIncrease}`,
    `command:${RGB_COMMAND_IDS.speedIncrease}`,
  ]);

  events.length = 0;
  store.set(2);
  expect(events).toEqual([
    'notify',
    'save:2',
    `command:${RGB_COMMAND_IDS.speedDecrease}`,
    `command:${RGB_COMMAND_IDS.speedDecrease}`,
    `command:${RGB_COMMAND_IDS.speedDecrease}`,
  ]);
});

test('computes rapid consecutive deltas from the latest stored speed', () => {
  const {store, storage, commands} = createControl();

  store.set(4);
  store.set(5);
  store.set(5);
  store.set(3);

  expect(store.getSnapshot()).toBe(3);
  expect(commands).toEqual([
    RGB_COMMAND_IDS.speedIncrease,
    RGB_COMMAND_IDS.speedIncrease,
    RGB_COMMAND_IDS.speedDecrease,
    RGB_COMMAND_IDS.speedDecrease,
  ]);
  expect(storage.setCalls).toBe(3);
  expect(storage.values.get(rgbSpeedStorageKey(device))).toBe('3');
});

test('keeps in-memory speed and commands when storage fails', () => {
  const storage = new FakeStorage();
  storage.failGet = true;
  storage.failSet = true;
  const {store, commands} = createControl(storage);
  expect(store.getSnapshot()).toBe(RGB_SPEED_LIMITS.default);

  expect(() => store.set(4)).not.toThrow();
  expect(store.getSnapshot()).toBe(4);
  expect(commands).toEqual([RGB_COMMAND_IDS.speedIncrease]);
});
