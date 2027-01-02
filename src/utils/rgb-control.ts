import {clampRgbSpeed, rgbSpeedCommands} from './rgb-domain';
import {
  loadRgbSpeed,
  saveRgbSpeed,
  type RgbSpeedDeviceIdentity,
  type RgbSpeedStorage,
} from './rgb-speed-memory';
import type {RgbCommand} from './zmkx';
import {createSnapshotStore} from './snapshot-store';

export type RgbSpeedControlOptions = {
  readonly identity: RgbSpeedDeviceIdentity;
  readonly control: (command: RgbCommand) => unknown;
  readonly storage?: RgbSpeedStorage;
};

export type RgbSpeedControl = {
  getSnapshot(): number;
  subscribe(listener: () => void): () => void;
  set(next: number): void;
};

export function createRgbSpeedControl({
  identity,
  control,
  storage,
}: RgbSpeedControlOptions): RgbSpeedControl {
  let speed = loadRgbSpeed(identity, storage);
  const store = createSnapshotStore(
    () => speed,
    (previous, next) => previous === next,
  );

  return {
    getSnapshot: store.getSnapshot,
    subscribe: store.subscribe,
    set(next) {
      const target = clampRgbSpeed(next);
      if (target === speed) return;
      const previous = speed;
      speed = target;
      store.update();
      saveRgbSpeed(identity, target, storage);
      for (const command of rgbSpeedCommands(previous, target)) {
        void control(command);
      }
    },
  };
}
