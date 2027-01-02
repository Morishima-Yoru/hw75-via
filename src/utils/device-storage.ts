export type DeviceIdentity = {
  readonly productName?: string;
  readonly vendorId: number;
  readonly productId: number;
};

export type DeviceStorage = Pick<Storage, 'getItem' | 'setItem'>;
export type RemovableDeviceStorage = DeviceStorage &
  Pick<Storage, 'removeItem'>;

export function defaultDeviceStorage(): RemovableDeviceStorage | undefined {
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

export function deviceStorageName(identity: DeviceIdentity) {
  const name = identity.productName?.trim();
  return (
    name || `Device ${hex4(identity.vendorId)}:${hex4(identity.productId)}`
  );
}

export function deviceStorageKey(prefix: string, identity: DeviceIdentity) {
  return `${prefix}:${hex4(identity.vendorId)}:${hex4(
    identity.productId,
  )}:${encodeURIComponent(deviceStorageName(identity))}`;
}
