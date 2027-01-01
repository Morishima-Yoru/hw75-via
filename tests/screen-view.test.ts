import {expect, test} from 'bun:test';
import {SCREEN_LANGUAGE_METADATA, screenView} from '../src/utils/screen-view';
import {SCREEN_LIMITS} from '../src/utils/zmkx-schema';
import {VU_STYLES} from '../src/utils/vu-styles';
import {
  SCREEN_LANGUAGES,
  SCREEN_PAGES,
  type ScreenConfig,
} from '../src/utils/zmkx-types';

function screenConfig(overrides: Partial<ScreenConfig> = {}): ScreenConfig {
  return {
    longPressMs: 650,
    heatHalfLifeMs: 450,
    wpmWindowS: 6,
    page: 1,
    pageOrder: [0, 1, 2],
    pageDisabled: [],
    ...overrides,
  };
}

test('exposes metadata for every screen language', () => {
  expect(SCREEN_LANGUAGE_METADATA).toEqual([
    {value: 0, label: 'English'},
    {value: 1, label: '繁體中文'},
    {value: 2, label: '简体中文'},
  ]);
  expect(SCREEN_LANGUAGE_METADATA.map((language) => language.value)).toEqual([
    ...SCREEN_LANGUAGES,
  ]);
});

test('resolves defaults without marking any page current when config is missing', () => {
  const view = screenView(undefined);

  expect(view).toEqual({
    language: 0,
    longPressMs: SCREEN_LIMITS.longPressMs.default,
    heatHalfLifeMs: SCREEN_LIMITS.heatHalfLifeMs.default,
    wpmWindowS: SCREEN_LIMITS.wpmWindowS.default,
    enabledPages: [...SCREEN_PAGES],
    disabledPages: [],
    currentPage: undefined,
    selectedStyle: VU_STYLES[0],
  });
  expect(view.currentPage).toBeUndefined();
  expect(view.selectedStyle.id).toBe(1);
});

test('resolves configured values for the tabs', () => {
  const view = screenView(
    screenConfig({
      language: 2,
      longPressMs: 750,
      heatHalfLifeMs: 250,
      wpmWindowS: 8,
      page: 2,
      pageOrder: [1, 2, 0],
      pageDisabled: [0],
      vuStyleId: 3,
    }),
  );

  expect(view).toEqual({
    language: 2,
    longPressMs: 750,
    heatHalfLifeMs: 250,
    wpmWindowS: 8,
    enabledPages: [1, 2],
    disabledPages: [0],
    currentPage: 2,
    selectedStyle: VU_STYLES.find((style) => style.id === 3),
  });
  expect(view.selectedStyle.id).toBe(3);
});

test('falls back to the default language and first VU style', () => {
  const view = screenView(screenConfig({vuStyleId: 99}));

  expect(view.language).toBe(SCREEN_LANGUAGE_METADATA[0].value);
  expect(view.language).toBe(0);
  expect(view.selectedStyle).toBe(VU_STYLES[0]);
  expect(screenView(screenConfig()).selectedStyle).toBe(VU_STYLES[0]);
});

test('resolves a disabled current page to the first enabled page', () => {
  const view = screenView(
    screenConfig({
      page: 0,
      pageOrder: [0, 2, 1],
      pageDisabled: [0],
    }),
  );

  expect(view.enabledPages).toEqual([2, 1]);
  expect(view.disabledPages).toEqual([0]);
  expect(view.currentPage).toBe(2);
});
