import {expect, test} from 'bun:test';
import {
  DYNAMIC_DEFAULT_SPLIT_RATIO,
  DYNAMIC_MAX_CONTROLS_WIDTH,
  DYNAMIC_MIN_CONTROLS_WIDTH,
  DYNAMIC_SPLIT_WIDTH_KEY,
  defaultControlsWidth,
  maxControlsWidthFor,
} from '../src/utils/dynamic-layout-prefs';
import {
  createSplitController,
  type SplitSnapshot,
} from '../src/utils/dynamic-layout-controller';

class FakeStorage {
  readonly values = new Map<string, string>();
  failGet = false;
  failSet = false;
  setCalls = 0;

  getItem(key: string) {
    if (this.failGet) throw new Error('SecurityError');
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string) {
    this.setCalls += 1;
    if (this.failSet) throw new Error('QuotaExceededError');
    this.values.set(key, value);
  }
}

test('starts unmeasured with loaded preference and no active drag', () => {
  const controller = createSplitController(new FakeStorage());
  const snapshot = controller.getSnapshot();

  expect(snapshot).toEqual({
    preferredWidth: null,
    containerWidth: 0,
    width: null,
    dragging: false,
    maxWidth: DYNAMIC_MAX_CONTROLS_WIDTH,
    aria: {
      min: DYNAMIC_MIN_CONTROLS_WIDTH,
      max: DYNAMIC_MAX_CONTROLS_WIDTH,
      now: DYNAMIC_MIN_CONTROLS_WIDTH,
    },
  });
  expect(controller.getSnapshot()).toBe(snapshot);
});

test('derives the default width from the container ratio', () => {
  const controller = createSplitController(new FakeStorage());
  controller.setContainerWidth(1000);
  const snapshot = controller.getSnapshot();

  expect(snapshot.containerWidth).toBe(1000);
  expect(snapshot.width).toBeCloseTo(1000 * DYNAMIC_DEFAULT_SPLIT_RATIO);
  expect(snapshot.width).toBe(defaultControlsWidth(1000));
  expect(snapshot.maxWidth).toBe(660);
  expect(snapshot.preferredWidth).toBeNull();
});

test('resolves a stored width against the container without saving on resize', () => {
  const storage = new FakeStorage();
  storage.values.set(DYNAMIC_SPLIT_WIDTH_KEY, '664');
  const controller = createSplitController(storage);
  expect(controller.getSnapshot().preferredWidth).toBe(664);

  controller.setContainerWidth(2602);
  expect(controller.getSnapshot().width).toBe(664);
  expect(controller.getSnapshot().maxWidth).toBe(DYNAMIC_MAX_CONTROLS_WIDTH);

  controller.setContainerWidth(1000);
  const resized = controller.getSnapshot();
  expect(resized.preferredWidth).toBe(664);
  expect(resized.width).toBe(660);
  expect(resized.maxWidth).toBe(660);
  expect(storage.values.get(DYNAMIC_SPLIT_WIDTH_KEY)).toBe('664');
  expect(storage.setCalls).toBe(0);
});

test('drags after begin, clamps against the drag rect and saves each move', () => {
  const storage = new FakeStorage();
  const controller = createSplitController(storage);
  controller.setContainerWidth(1300);
  const initialWidth = controller.getSnapshot().width;

  controller.dragTo(700);
  expect(controller.endDrag()).toBe(false);
  expect(controller.getSnapshot().preferredWidth).toBeNull();
  expect(controller.getSnapshot().dragging).toBe(false);
  expect(storage.setCalls).toBe(0);

  controller.beginDrag({left: 200, width: 1300});
  expect(controller.getSnapshot().dragging).toBe(true);
  expect(controller.getSnapshot().preferredWidth).toBeNull();
  expect(controller.getSnapshot().width).toBe(initialWidth);

  controller.dragTo(200 + 700);
  expect(controller.getSnapshot()).toMatchObject({
    preferredWidth: 700,
    width: 700,
    dragging: true,
  });
  expect(storage.values.get(DYNAMIC_SPLIT_WIDTH_KEY)).toBe('700');
  expect(storage.setCalls).toBe(1);

  controller.dragTo(200 + 5000);
  expect(controller.getSnapshot().preferredWidth).toBe(
    maxControlsWidthFor(1300),
  );
  expect(storage.values.get(DYNAMIC_SPLIT_WIDTH_KEY)).toBe('960');

  controller.beginDrag({left: 150, width: 1000});
  controller.dragTo(150 + 900);
  expect(controller.getSnapshot().preferredWidth).toBe(
    maxControlsWidthFor(1000),
  );
  controller.dragTo(150 + 20);
  expect(controller.getSnapshot().preferredWidth).toBe(
    DYNAMIC_MIN_CONTROLS_WIDTH,
  );
  expect(storage.values.get(DYNAMIC_SPLIT_WIDTH_KEY)).toBe('340');

  expect(controller.endDrag()).toBe(true);
  expect(controller.getSnapshot().dragging).toBe(false);
  expect(controller.endDrag()).toBe(false);

  const calls = storage.setCalls;
  controller.dragTo(150 + 500);
  expect(controller.getSnapshot().preferredWidth).toBe(
    DYNAMIC_MIN_CONTROLS_WIDTH,
  );
  expect(storage.setCalls).toBe(calls);
});

test('reset uses the default width and is a no-op before the container is measured', () => {
  const storage = new FakeStorage();
  storage.values.set(DYNAMIC_SPLIT_WIDTH_KEY, '664');
  const controller = createSplitController(storage);
  controller.reset();
  expect(controller.getSnapshot().preferredWidth).toBe(664);
  expect(controller.getSnapshot().width).toBeNull();
  expect(storage.setCalls).toBe(0);

  controller.setContainerWidth(1000);
  controller.beginDrag({left: 0, width: 1000});
  controller.dragTo(700);
  controller.endDrag();
  expect(controller.getSnapshot().preferredWidth).toBe(660);

  controller.reset();
  expect(controller.getSnapshot().preferredWidth).toBe(520);
  expect(controller.getSnapshot().width).toBe(520);
  expect(storage.values.get(DYNAMIC_SPLIT_WIDTH_KEY)).toBe('520');
  expect(storage.setCalls).toBe(2);
});

test('Home resets while arrows stay handled when unmeasured', () => {
  const storage = new FakeStorage();
  const controller = createSplitController(storage);

  expect(controller.keyDown('Home')).toBe(true);
  expect(controller.keyDown('ArrowRight')).toBe(true);
  expect(controller.keyDown('ArrowLeft', {shiftKey: true})).toBe(true);
  expect(controller.getSnapshot().preferredWidth).toBeNull();
  expect(storage.setCalls).toBe(0);

  controller.setContainerWidth(1000);
  controller.keyDown('ArrowRight', {shiftKey: true});
  expect(controller.getSnapshot().preferredWidth).toBe(600);

  expect(controller.keyDown('Home')).toBe(true);
  expect(controller.getSnapshot().preferredWidth).toBe(520);
  expect(controller.getSnapshot().width).toBe(520);
  expect(storage.values.get(DYNAMIC_SPLIT_WIDTH_KEY)).toBe('520');
});

test('keeps working in memory when storage is unavailable or throws', () => {
  const unreadable = new FakeStorage();
  unreadable.failGet = true;
  const controller = createSplitController(unreadable);
  expect(controller.getSnapshot().preferredWidth).toBeNull();
  controller.setContainerWidth(1000);
  expect(controller.getSnapshot().width).toBe(520);

  const unwritable = new FakeStorage();
  unwritable.failSet = true;
  const saved = createSplitController(unwritable);
  saved.setContainerWidth(1000);
  expect(() => saved.keyDown('ArrowRight')).not.toThrow();
  expect(saved.getSnapshot().preferredWidth).toBe(540);
  expect(() => saved.reset()).not.toThrow();
  expect(saved.getSnapshot().preferredWidth).toBe(520);
  expect(() => {
    saved.beginDrag({left: 0, width: 1000});
    saved.dragTo(600);
  }).not.toThrow();
  expect(saved.getSnapshot().preferredWidth).toBe(600);

  const domless = createSplitController();
  domless.setContainerWidth(1000);
  expect(domless.getSnapshot().width).toBe(520);
  expect(() => domless.reset()).not.toThrow();
});

test('notifies subscribers only when the snapshot changes', () => {
  const storage = new FakeStorage();
  const controller = createSplitController(storage);
  const seen: SplitSnapshot[] = [];
  const unsubscribe = controller.subscribe(() => {
    seen.push(controller.getSnapshot());
  });

  controller.keyDown('ArrowRight');
  controller.keyDown('Home');
  controller.dragTo(500);
  controller.endDrag();
  controller.reset();
  controller.setContainerWidth(0);
  expect(seen).toHaveLength(0);

  controller.setContainerWidth(1000);
  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatchObject({
    containerWidth: 1000,
    width: 520,
    maxWidth: 660,
  });

  controller.setContainerWidth(1000.2);
  controller.setContainerWidth(1000);
  expect(seen).toHaveLength(1);

  controller.keyDown('a');
  controller.dragTo(999);
  controller.endDrag();
  expect(seen).toHaveLength(1);

  controller.keyDown('ArrowRight', {shiftKey: true});
  expect(seen).toHaveLength(2);
  expect(seen[1]).toMatchObject({preferredWidth: 600, width: 600});

  controller.beginDrag({left: 0, width: 1000});
  expect(seen).toHaveLength(3);
  expect(seen[2].dragging).toBe(true);

  controller.dragTo(700);
  expect(seen).toHaveLength(4);
  expect(seen[3]).toMatchObject({preferredWidth: 660, width: 660});

  controller.dragTo(9000);
  expect(seen).toHaveLength(4);

  controller.endDrag();
  expect(seen).toHaveLength(5);
  expect(seen[4].dragging).toBe(false);

  controller.endDrag();
  expect(seen).toHaveLength(5);

  unsubscribe();
  controller.setContainerWidth(1200);
  expect(seen).toHaveLength(5);
  expect(controller.getSnapshot().containerWidth).toBe(1200);
});

test('reports rounded aria widths with the minimum fallback', () => {
  const controller = createSplitController(new FakeStorage());
  expect(controller.getSnapshot().aria).toEqual({
    min: DYNAMIC_MIN_CONTROLS_WIDTH,
    max: DYNAMIC_MAX_CONTROLS_WIDTH,
    now: DYNAMIC_MIN_CONTROLS_WIDTH,
  });

  controller.setContainerWidth(1000.7);
  expect(controller.getSnapshot().aria).toEqual({
    min: DYNAMIC_MIN_CONTROLS_WIDTH,
    max: 661,
    now: 520,
  });
});

test('steps width with keyboard arrows using fine and coarse shift steps', () => {
  const storage = new FakeStorage();
  const controller = createSplitController(storage);
  controller.setContainerWidth(1000);

  expect(controller.keyDown('a', {shiftKey: false})).toBe(false);
  expect(controller.keyDown('ArrowUp', {shiftKey: false})).toBe(false);
  expect(controller.keyDown('ArrowUp')).toBe(false);
  expect(storage.setCalls).toBe(0);
  expect(controller.getSnapshot().preferredWidth).toBeNull();

  expect(controller.keyDown('ArrowRight', {shiftKey: false})).toBe(true);
  expect(controller.getSnapshot().preferredWidth).toBe(540);
  expect(controller.getSnapshot().width).toBe(540);
  expect(storage.values.get(DYNAMIC_SPLIT_WIDTH_KEY)).toBe('540');

  expect(controller.keyDown('ArrowRight', {shiftKey: true})).toBe(true);
  expect(controller.getSnapshot().preferredWidth).toBe(620);

  expect(controller.keyDown('ArrowLeft', {shiftKey: false})).toBe(true);
  expect(controller.getSnapshot().preferredWidth).toBe(600);

  expect(controller.keyDown('ArrowLeft', {shiftKey: true})).toBe(true);
  expect(controller.getSnapshot().preferredWidth).toBe(520);
  expect(storage.values.get(DYNAMIC_SPLIT_WIDTH_KEY)).toBe('520');

  controller.keyDown('ArrowRight', {shiftKey: true});
  controller.keyDown('ArrowRight', {shiftKey: true});
  controller.keyDown('ArrowRight', {shiftKey: true});
  expect(controller.getSnapshot().preferredWidth).toBe(660);
  expect(controller.getSnapshot().width).toBe(660);
  expect(storage.values.get(DYNAMIC_SPLIT_WIDTH_KEY)).toBe('660');

  controller.keyDown('ArrowLeft', {shiftKey: true});
  controller.keyDown('ArrowLeft', {shiftKey: true});
  controller.keyDown('ArrowLeft', {shiftKey: true});
  controller.keyDown('ArrowLeft', {shiftKey: true});
  controller.keyDown('ArrowLeft', {shiftKey: true});
  expect(controller.getSnapshot().preferredWidth).toBe(340);
  expect(storage.values.get(DYNAMIC_SPLIT_WIDTH_KEY)).toBe('340');
});
