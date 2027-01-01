import {expect, test} from 'bun:test';
import {
  MIN_ENABLED_SCREEN_PAGES,
  isScreenPageLayoutValid,
  packScreenPages,
  resolveCurrentPage,
  splitScreenPages,
} from '../src/utils/screen-pages';

test('splits page order into enabled and disabled columns', () => {
  expect(splitScreenPages([2, 0, 1], [0])).toEqual({
    enabled: [2, 1],
    disabled: [0],
  });
  expect(splitScreenPages([1, 2, 0], [2, 0])).toEqual({
    enabled: [1],
    disabled: [2, 0],
  });
});

test('defaults to every screen page enabled when config is missing', () => {
  expect(splitScreenPages()).toEqual({
    enabled: [0, 1, 2],
    disabled: [],
  });
  expect(splitScreenPages(undefined, undefined)).toEqual({
    enabled: [0, 1, 2],
    disabled: [],
  });
  expect(splitScreenPages(undefined, [1])).toEqual({
    enabled: [0, 2],
    disabled: [1],
  });
});

test('packs enabled then disabled pages into the persisted layout and round-trips', () => {
  const update = packScreenPages([2, 0], [1]);

  expect(update).toEqual({
    pageOrder: [2, 0, 1],
    pageDisabled: [1],
  });
  expect(splitScreenPages(update.pageOrder, update.pageDisabled)).toEqual({
    enabled: [2, 0],
    disabled: [1],
  });

  const multiDisabled = packScreenPages([0], [2, 1]);
  expect(multiDisabled).toEqual({
    pageOrder: [0, 2, 1],
    pageDisabled: [2, 1],
  });
  expect(
    splitScreenPages(multiDisabled.pageOrder, multiDisabled.pageDisabled),
  ).toEqual({
    enabled: [0],
    disabled: [2, 1],
  });
});

test('keeps an enabled current page and falls back to the first enabled page', () => {
  expect(resolveCurrentPage(1, [2, 1, 0])).toBe(1);
  expect(resolveCurrentPage(0, [2, 1])).toBe(2);
  expect(resolveCurrentPage(undefined, [2, 1])).toBe(2);
  expect(resolveCurrentPage(1, [])).toBe(0);
});

test('resolves a disabled current page through a packed layout', () => {
  const update = packScreenPages([2], [1, 0]);
  const {enabled} = splitScreenPages(update.pageOrder, update.pageDisabled);

  expect(resolveCurrentPage(1, enabled)).toBe(2);
});

test('requires at least one enabled page', () => {
  expect(MIN_ENABLED_SCREEN_PAGES).toBe(1);
  expect(isScreenPageLayoutValid([0])).toBe(true);
  expect(isScreenPageLayoutValid([2, 1])).toBe(true);
  expect(isScreenPageLayoutValid([])).toBe(false);
});
