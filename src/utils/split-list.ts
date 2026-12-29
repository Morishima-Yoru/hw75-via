export type SplitListKey = string | number;

export type SplitListState<T> = {
  enabled: readonly T[];
  disabled: readonly T[];
};

export type SplitListDestination =
  | {
      list: 'enabled';
      targetKey?: SplitListKey | null;
      after?: boolean;
    }
  | {list: 'disabled'};

export type SplitListOptions = {
  minEnabled?: number;
};

export function moveSplitListItem<T>(
  state: SplitListState<T>,
  getKey: (item: T) => SplitListKey,
  draggingKey: SplitListKey,
  destination: SplitListDestination,
  options: SplitListOptions = {},
): {enabled: T[]; disabled: T[]} | null {
  let dragging: T | undefined;

  for (const item of state.enabled) {
    if (getKey(item) === draggingKey) {
      dragging = item;
      break;
    }
  }
  if (dragging === undefined) {
    for (const item of state.disabled) {
      if (getKey(item) === draggingKey) {
        dragging = item;
        break;
      }
    }
  }
  if (dragging === undefined) return null;

  if (destination.list === 'disabled') {
    if (state.disabled.some((item) => getKey(item) === draggingKey)) {
      return null;
    }

    const nextEnabled = state.enabled.filter(
      (item) => getKey(item) !== draggingKey,
    );
    if (nextEnabled.length < (options.minEnabled ?? 0)) {
      return null;
    }

    return {
      enabled: nextEnabled,
      disabled: [...state.disabled, dragging],
    };
  }

  const targetKey = destination.targetKey ?? null;
  const after = destination.after ?? false;

  if (targetKey !== null && targetKey === draggingKey) {
    return null;
  }

  const enabled = state.enabled.filter((item) => getKey(item) !== draggingKey);
  let index = enabled.length;

  if (targetKey !== null) {
    const targetIndex = enabled.findIndex((item) => getKey(item) === targetKey);
    if (targetIndex >= 0) index = targetIndex + (after ? 1 : 0);
  }

  const nextEnabled = [...enabled];
  nextEnabled.splice(index, 0, dragging);

  return {
    enabled: nextEnabled,
    disabled: state.disabled.filter((item) => getKey(item) !== draggingKey),
  };
}
