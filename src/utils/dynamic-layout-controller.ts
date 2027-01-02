import {
  DYNAMIC_MIN_CONTROLS_WIDTH,
  clampControlsWidth,
  defaultControlsWidth,
  loadControlsWidth,
  maxControlsWidthFor,
  saveControlsWidth,
  type LayoutPrefsStorage,
} from './dynamic-layout-prefs';

export type SplitRect = {
  readonly left: number;
  readonly width: number;
};

export type SplitSnapshot = {
  readonly preferredWidth: number | null;
  readonly containerWidth: number;
  readonly width: number | null;
  readonly dragging: boolean;
  readonly maxWidth: number;
};

export type SplitAriaWidths = {
  readonly min: number;
  readonly max: number;
  readonly now: number;
};

export function createSplitController(storage?: LayoutPrefsStorage) {
  const listeners = new Set<() => void>();
  let preferredWidth = loadControlsWidth(storage);
  let containerWidth = 0;
  let dragging = false;
  let dragRect: SplitRect | null = null;
  let snapshot = buildSnapshot();

  function buildSnapshot(): SplitSnapshot {
    return {
      preferredWidth,
      containerWidth,
      width:
        containerWidth > 0
          ? preferredWidth === null
            ? defaultControlsWidth(containerWidth)
            : clampControlsWidth(preferredWidth, containerWidth)
          : null,
      dragging,
      maxWidth: maxControlsWidthFor(containerWidth),
    };
  }

  function publish() {
    const next = buildSnapshot();
    const current = snapshot;
    if (
      Object.is(next.preferredWidth, current.preferredWidth) &&
      Object.is(next.containerWidth, current.containerWidth) &&
      Object.is(next.width, current.width) &&
      Object.is(next.dragging, current.dragging) &&
      Object.is(next.maxWidth, current.maxWidth)
    ) {
      return;
    }
    snapshot = next;
    for (const listener of listeners) listener();
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function applyWidth(next: number, width: number) {
    const clamped = clampControlsWidth(next, width);
    preferredWidth = clamped;
    saveControlsWidth(clamped, storage);
    publish();
  }

  function setContainerWidth(width: number) {
    if (Math.abs(containerWidth - width) < 0.5) return;
    containerWidth = width;
    publish();
  }

  function beginDrag(rect: SplitRect) {
    dragRect = {left: rect.left, width: rect.width};
    dragging = true;
    publish();
  }

  function dragTo(clientX: number) {
    if (!dragRect) return;
    applyWidth(clientX - dragRect.left, dragRect.width);
  }

  function endDrag() {
    if (!dragRect) return false;
    dragRect = null;
    dragging = false;
    publish();
    return true;
  }

  function reset() {
    if (containerWidth <= 0) return;
    applyWidth(defaultControlsWidth(containerWidth), containerWidth);
  }

  function keyDown(
    key: string,
    options: {readonly shiftKey?: boolean} = {},
  ) {
    if (key === 'Home') {
      reset();
      return true;
    }
    if (key !== 'ArrowLeft' && key !== 'ArrowRight') return false;
    if (containerWidth <= 0) return true;
    const current = snapshot.width ?? defaultControlsWidth(containerWidth);
    const step = Math.max(
      8,
      containerWidth * (options.shiftKey ? 0.08 : 0.02),
    );
    applyWidth(current + (key === 'ArrowLeft' ? -step : step), containerWidth);
    return true;
  }

  function getAriaWidths(): SplitAriaWidths {
    return {
      min: DYNAMIC_MIN_CONTROLS_WIDTH,
      max: Math.round(snapshot.maxWidth),
      now: Math.round(snapshot.width ?? DYNAMIC_MIN_CONTROLS_WIDTH),
    };
  }

  return {
    getSnapshot: () => snapshot,
    getAriaWidths,
    subscribe,
    setContainerWidth,
    beginDrag,
    dragTo,
    endDrag,
    keyDown,
    reset,
  };
}
