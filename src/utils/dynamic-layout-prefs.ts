export const DYNAMIC_DEFAULT_SPLIT_RATIO = 0.52;
export const DYNAMIC_MIN_CONTROLS_WIDTH = 340;
export const DYNAMIC_MAX_CONTROLS_WIDTH = 992;
export const DYNAMIC_MIN_STAGE_WIDTH = 340;
export const DYNAMIC_SPLIT_WIDTH_KEY = 'hw75-dynamic:split-width';

export type LayoutPrefsStorage = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): LayoutPrefsStorage | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function clampStoredWidth(value: number) {
  return Math.min(
    DYNAMIC_MAX_CONTROLS_WIDTH,
    Math.max(DYNAMIC_MIN_CONTROLS_WIDTH, value),
  );
}

export function clampControlsWidth(value: number, containerWidth: number) {
  if (!Number.isFinite(value)) return DYNAMIC_MIN_CONTROLS_WIDTH;
  const maxAvailable =
    containerWidth > 0
      ? containerWidth - DYNAMIC_MIN_STAGE_WIDTH
      : DYNAMIC_MAX_CONTROLS_WIDTH;
  const max = Math.max(
    DYNAMIC_MIN_CONTROLS_WIDTH,
    Math.min(DYNAMIC_MAX_CONTROLS_WIDTH, maxAvailable),
  );
  return Math.min(max, Math.max(DYNAMIC_MIN_CONTROLS_WIDTH, value));
}

export function defaultControlsWidth(containerWidth: number) {
  return clampControlsWidth(
    containerWidth * DYNAMIC_DEFAULT_SPLIT_RATIO,
    containerWidth,
  );
}

export function loadControlsWidth(
  storage: LayoutPrefsStorage | undefined = defaultStorage(),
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
  storage: LayoutPrefsStorage | undefined = defaultStorage(),
): void {
  if (!Number.isFinite(width) || !storage) return;
  try {
    storage.setItem(DYNAMIC_SPLIT_WIDTH_KEY, String(clampStoredWidth(width)));
  } catch {
    // Storage may be unavailable or full; keep the in-memory width usable.
  }
}