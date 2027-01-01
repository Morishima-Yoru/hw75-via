import {
  EINK_DEFAULT_OPTIONS,
  type EinkOptions,
  type EinkSource,
} from './eink-job';
import {HEIGHT, WIDTH} from './hw75-constants';

export const EINK_MEMORY_VERSION = 1;
export const EINK_STORAGE_PREFIX = 'hw75-dynamic:eink';
export const EINK_LEGACY_PREFIX = 'hw75-dynamic-prototype:eink';
export const EINK_LEGACY_GLOBAL_KEY = EINK_LEGACY_PREFIX;

export type EinkDeviceIdentity = {
  readonly productName?: string;
  readonly vendorId: number;
  readonly productId: number;
};

export type EinkMemory = {
  readonly deviceName: string;
  readonly fileName?: string;
  readonly source?: EinkSource;
  readonly options: EinkOptions;
  readonly ack?: number;
};

export type EinkMemorySave = {
  readonly source: EinkSource;
  readonly options: EinkOptions;
  readonly ack?: number;
};

export type EinkStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): EinkStorage | undefined {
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

export function einkDeviceName(identity: EinkDeviceIdentity) {
  const name = identity.productName?.trim();
  return name || `Device ${hex4(identity.vendorId)}:${hex4(identity.productId)}`;
}

export function einkStorageKey(identity: EinkDeviceIdentity) {
  return `${EINK_STORAGE_PREFIX}:${hex4(identity.vendorId)}:${hex4(
    identity.productId,
  )}:${encodeURIComponent(einkDeviceName(identity))}`;
}

function bytesToBase64(bytes: Uint8Array | Uint8ClampedArray) {
  let binary = '';
  const chunkSize = 8192;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const end = Math.min(bytes.length, offset + chunkSize);
    for (let index = offset; index < end; index++) {
      binary += String.fromCharCode(bytes[index]);
    }
  }
  return btoa(binary);
}

function base64ToBytes(value: string) {
  try {
    const binary = atob(value);
    const bytes = new Uint8ClampedArray(binary.length);
    for (let index = 0; index < binary.length; index++) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return undefined;
  }
}

function parseOptions(record: Record<string, unknown>): EinkOptions {
  const threshold =
    typeof record.threshold === 'number' && Number.isFinite(record.threshold)
      ? Math.min(255, Math.max(0, Math.round(record.threshold)))
      : EINK_DEFAULT_OPTIONS.threshold;
  return {
    threshold,
    invert:
      typeof record.invert === 'boolean'
        ? record.invert
        : EINK_DEFAULT_OPTIONS.invert,
    dither:
      typeof record.dither === 'boolean'
        ? record.dither
        : EINK_DEFAULT_OPTIONS.dither,
  };
}

function parseMemory(
  raw: string,
  expectedDeviceName?: string,
): Omit<EinkMemory, 'deviceName'> | undefined {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  if (
    expectedDeviceName !== undefined &&
    typeof record.deviceName === 'string' &&
    record.deviceName !== expectedDeviceName
  ) {
    return undefined;
  }
  const fileName =
    typeof record.fileName === 'string' && record.fileName
      ? record.fileName
      : undefined;
  let source: EinkSource | undefined;
  if (typeof record.pixels === 'string' && fileName) {
    const pixels = base64ToBytes(record.pixels);
    if (pixels?.length === WIDTH * HEIGHT * 4) {
      source = {name: fileName, pixels};
    }
  }
  const ack =
    typeof record.ack === 'number' && Number.isFinite(record.ack)
      ? record.ack
      : undefined;
  return {
    ...(fileName !== undefined ? {fileName} : {}),
    ...(source !== undefined ? {source} : {}),
    options: parseOptions(record),
    ...(ack !== undefined ? {ack} : {}),
  };
}

function serializeMemory(deviceName: string, memory: Omit<EinkMemory, 'deviceName'>) {
  return JSON.stringify({
    version: EINK_MEMORY_VERSION,
    deviceName,
    ...(memory.fileName !== undefined ? {fileName: memory.fileName} : {}),
    ...(memory.source
      ? {pixels: bytesToBase64(memory.source.pixels)}
      : {}),
    threshold: memory.options.threshold,
    invert: memory.options.invert,
    dither: memory.options.dither,
    ...(memory.ack !== undefined ? {ack: memory.ack} : {}),
  });
}

export function loadEinkMemory(
  identity: EinkDeviceIdentity,
  storage: EinkStorage | undefined = defaultStorage(),
): EinkMemory | undefined {
  if (!storage) return undefined;
  const deviceName = einkDeviceName(identity);
  const key = einkStorageKey(identity);
  try {
    const raw = storage.getItem(key);
    if (raw) {
      const memory = parseMemory(raw, deviceName);
      return memory ? {deviceName, ...memory} : undefined;
    }

    const legacyKey = `${EINK_LEGACY_PREFIX}:${encodeURIComponent(deviceName)}`;
    let legacyRaw = storage.getItem(legacyKey);
    let sourceKey = legacyKey;
    if (!legacyRaw) {
      legacyRaw = storage.getItem(EINK_LEGACY_GLOBAL_KEY);
      sourceKey = EINK_LEGACY_GLOBAL_KEY;
    }
    if (!legacyRaw) return undefined;
    const legacy = parseMemory(legacyRaw, deviceName);
    if (!legacy) return undefined;
    const migrated = {deviceName, ...legacy};
    try {
      storage.setItem(key, serializeMemory(deviceName, legacy));
      storage.removeItem(sourceKey);
    } catch {
      // Keep legacy data readable when migration cannot be persisted.
    }
    return migrated;
  } catch {
    return undefined;
  }
}

export function saveEinkMemory(
  identity: EinkDeviceIdentity,
  memory: EinkMemorySave,
  storage: EinkStorage | undefined = defaultStorage(),
) {
  if (!storage) return false;
  if (memory.source.pixels.length !== WIDTH * HEIGHT * 4) return false;
  const deviceName = einkDeviceName(identity);
  try {
    storage.setItem(
      einkStorageKey(identity),
      serializeMemory(deviceName, {
        fileName: memory.source.name,
        source: memory.source,
        options: memory.options,
        ...(memory.ack !== undefined ? {ack: memory.ack} : {}),
      }),
    );
    return true;
  } catch {
    return false;
  }
}
