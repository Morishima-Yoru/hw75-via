import {
  defaultDeviceStorage,
  deviceStorageKey,
  type DeviceIdentity,
  type DeviceStorage,
} from './device-storage';
import {clampRgbSpeed, RGB_SPEED_LIMITS} from './rgb-domain';

export const RGB_SPEED_STORAGE_PREFIX = 'hw75-dynamic:rgb-speed';

export type RgbSpeedDeviceIdentity = DeviceIdentity;
export type RgbSpeedStorage = DeviceStorage;

export function rgbSpeedStorageKey(identity: RgbSpeedDeviceIdentity) {
  return deviceStorageKey(RGB_SPEED_STORAGE_PREFIX, identity);
}

// shortcut: legacy firmware has no RGB speed readback, so remember the last UI
// value per device until the rgbSpeed feature is available.
export function loadRgbSpeed(
  identity: RgbSpeedDeviceIdentity,
  storage: RgbSpeedStorage | undefined = defaultDeviceStorage(),
): number {
  if (!storage) return RGB_SPEED_LIMITS.default;
  try {
    const raw = storage.getItem(rgbSpeedStorageKey(identity));
    if (raw === null || raw.trim() === '') return RGB_SPEED_LIMITS.default;
    const value = Number(raw);
    return Number.isFinite(value)
      ? clampRgbSpeed(value)
      : RGB_SPEED_LIMITS.default;
  } catch {
    return RGB_SPEED_LIMITS.default;
  }
}

export function saveRgbSpeed(
  identity: RgbSpeedDeviceIdentity,
  speed: number,
  storage: RgbSpeedStorage | undefined = defaultDeviceStorage(),
): void {
  if (!Number.isFinite(speed) || !storage) return;
  try {
    storage.setItem(
      rgbSpeedStorageKey(identity),
      String(clampRgbSpeed(speed)),
    );
  } catch {
    // Storage may be unavailable or full; keep the in-memory speed usable.
  }
}
