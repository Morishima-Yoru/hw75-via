import {
  defaultDeviceStorage,
  type DeviceStorage,
} from './device-storage';

export const DYNAMIC_DEFAULT_SPLIT_RATIO = 0.52;
export const DYNAMIC_MIN_CONTROLS_WIDTH = 340;
export const DYNAMIC_MAX_CONTROLS_WIDTH = 992;
export const DYNAMIC_MIN_STAGE_WIDTH = 340;
export const DYNAMIC_SPLIT_WIDTH_KEY = 'hw75-dynamic:split-width';

export type LayoutPrefsStorage = DeviceStorage;

function clampStoredWidth(value: number) {
  return Math.min(
    DYNAMIC_MAX_CONTROLS_WIDTH,
    Math.max(DYNAMIC_MIN_CONTROLS_WIDTH, value),
  );
}

export function maxControlsWidthFor(containerWidth: number) {
  const maxAvailable =
    containerWidth > 0
      ? containerWidth - DYNAMIC_MIN_STAGE_WIDTH
      : DYNAMIC_MAX_CONTROLS_WIDTH;
  return Math.max(
    DYNAMIC_MIN_CONTROLS_WIDTH,
    Math.min(DYNAMIC_MAX_CONTROLS_WIDTH, maxAvailable),
  );
}

export function clampControlsWidth(value: number, containerWidth: number) {
  if (!Number.isFinite(value)) return DYNAMIC_MIN_CONTROLS_WIDTH;
  const max = maxControlsWidthFor(containerWidth);
  return Math.min(max, Math.max(DYNAMIC_MIN_CONTROLS_WIDTH, value));
}

export function defaultControlsWidth(containerWidth: number) {
  return clampControlsWidth(
    containerWidth * DYNAMIC_DEFAULT_SPLIT_RATIO,
    containerWidth,
  );
}

export function loadControlsWidth(
  storage: LayoutPrefsStorage | undefined = defaultDeviceStorage(),
): number | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(DYNAMIC_SPLIT_WIDTH_KEY);
    if (raw === null || raw.trim() === '') return null;
    const value = Number(raw);
    if (!Number.isFinite(value)) return null;
    return clampStoredWidth(value);
  } catch {
    return null;
  }
}

export function saveControlsWidth(
  width: number,
  storage: LayoutPrefsStorage | undefined = defaultDeviceStorage(),
): void {
  if (!Number.isFinite(width) || !storage) return;
  try {
    storage.setItem(DYNAMIC_SPLIT_WIDTH_KEY, String(clampStoredWidth(width)));
  } catch {
    // Storage may be unavailable or full; keep the in-memory width usable.
  }
}