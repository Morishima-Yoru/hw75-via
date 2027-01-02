export const DYNAMIC_DEFAULT_SPLIT_RATIO = 0.52;
export const DYNAMIC_MIN_SPLIT_RATIO = 0.25;
export const DYNAMIC_MAX_SPLIT_RATIO = 0.8;
export const DYNAMIC_SPLIT_RATIO_KEY = 'hw75-dynamic:split-ratio';

const MIN_CONTROLS_PX = 340;
const MIN_STAGE_PX = 340;

export type LayoutPrefsStorage = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): LayoutPrefsStorage | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function clampBounds(value: number) {
  return Math.min(
    DYNAMIC_MAX_SPLIT_RATIO,
    Math.max(DYNAMIC_MIN_SPLIT_RATIO, value),
  );
}

export function clampSplitRatio(value: number, width: number) {
  if (width <= 0) return clampBounds(value);
  const min = Math.max(
    DYNAMIC_MIN_SPLIT_RATIO,
    Math.min(DYNAMIC_MAX_SPLIT_RATIO, MIN_CONTROLS_PX / width),
  );
  const max = Math.min(
    DYNAMIC_MAX_SPLIT_RATIO,
    Math.max(DYNAMIC_MIN_SPLIT_RATIO, 1 - MIN_STAGE_PX / width),
  );
  if (min > max) return (min + max) / 2;
  return Math.min(max, Math.max(min, value));
}

export function loadSplitRatio(
  storage: LayoutPrefsStorage | undefined = defaultStorage(),
): number {
  if (!storage) return DYNAMIC_DEFAULT_SPLIT_RATIO;
  try {
    const raw = storage.getItem(DYNAMIC_SPLIT_RATIO_KEY);
    if (raw === null || raw.trim() === '') return DYNAMIC_DEFAULT_SPLIT_RATIO;
    const value = Number(raw);
    if (!Number.isFinite(value)) return DYNAMIC_DEFAULT_SPLIT_RATIO;
    return clampBounds(value);
  } catch {
    return DYNAMIC_DEFAULT_SPLIT_RATIO;
  }
}

export function saveSplitRatio(
  ratio: number,
  storage: LayoutPrefsStorage | undefined = defaultStorage(),
): void {
  if (!Number.isFinite(ratio) || !storage) return;
  try {
    storage.setItem(DYNAMIC_SPLIT_RATIO_KEY, String(clampBounds(ratio)));
  } catch {
    // Storage may be unavailable or full; keep the in-memory ratio usable.
  }
}
