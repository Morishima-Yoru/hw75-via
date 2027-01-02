import {clampRgbSpeed, rgbSpeedCommands} from './rgb-domain';
import {
  loadRgbSpeed,
  saveRgbSpeed,
  type RgbSpeedDeviceIdentity,
  type RgbSpeedStorage,
} from './rgb-speed-memory';
import type {RgbCommand} from './zmkx';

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
  const listeners = new Set<() => void>();
  let speed = loadRgbSpeed(identity, storage);

  return {
    getSnapshot: () => speed,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next) {
      const target = clampRgbSpeed(next);
      if (target === speed) return;
      const previous = speed;
      speed = target;
      for (const listener of listeners) listener();
      saveRgbSpeed(identity, target, storage);
      for (const command of rgbSpeedCommands(previous, target)) {
        void control(command);
      }
    },
  };
}
