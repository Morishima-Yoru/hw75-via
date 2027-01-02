import {clampRgbSpeed, RGB_SPEED_LIMITS} from './rgb-domain';

export const RGB_SPEED_STORAGE_PREFIX = 'hw75-dynamic:rgb-speed';

export type RgbSpeedDeviceIdentity = {
  readonly productName?: string;
  readonly vendorId: number;
  readonly productId: number;
};

export type RgbSpeedStorage = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): RgbSpeedStorage | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function hex4(value: number) {
  return (value & 0xffff).toString(16).padStart(4, '0');
}

function deviceName(identity: RgbSpeedDeviceIdentity) {
  const name = identity.productName?.trim();
  return name || `Device ${hex4(identity.vendorId)}:${hex4(identity.productId)}`;
}

export function rgbSpeedStorageKey(identity: RgbSpeedDeviceIdentity) {
  return `${RGB_SPEED_STORAGE_PREFIX}:${hex4(identity.vendorId)}:${hex4(
    identity.productId,
  )}:${encodeURIComponent(deviceName(identity))}`;
}

// shortcut: firmware has no RGB speed readback, so remember the last UI value
// per device until RGB state exposes the current speed.
export function loadRgbSpeed(
  identity: RgbSpeedDeviceIdentity,
  storage: RgbSpeedStorage | undefined = defaultStorage(),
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
  storage: RgbSpeedStorage | undefined = defaultStorage(),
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
