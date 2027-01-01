import {resolveCurrentPage, splitScreenPages} from './screen-pages';
import {SCREEN_LIMITS} from './zmkx-schema';
import type {ScreenConfig, ScreenLanguage, ScreenPage} from './zmkx-types';
import {findVuStyle, VU_STYLES, type VuStyle} from './vu-styles';

export type ScreenLanguageMetadata = {
  readonly value: ScreenLanguage;
  readonly label: string;
};

export const SCREEN_LANGUAGE_METADATA: readonly ScreenLanguageMetadata[] = [
  {value: 0, label: 'English'},
  {value: 1, label: '繁體中文'},
  {value: 2, label: '简体中文'},
];

export type ScreenView = {
  readonly language: ScreenLanguage;
  readonly longPressMs: number;
  readonly heatHalfLifeMs: number;
  readonly wpmWindowS: number;
  readonly enabledPages: ScreenPage[];
  readonly disabledPages: ScreenPage[];
  readonly currentPage: ScreenPage | undefined;
  readonly selectedStyle: VuStyle;
};

export function screenView(config: ScreenConfig | undefined): ScreenView {
  const {enabled, disabled} = splitScreenPages(
    config?.pageOrder,
    config?.pageDisabled,
  );
  return {
    language: config?.language ?? SCREEN_LANGUAGE_METADATA[0].value,
    longPressMs: config?.longPressMs ?? SCREEN_LIMITS.longPressMs.default,
    heatHalfLifeMs:
      config?.heatHalfLifeMs ?? SCREEN_LIMITS.heatHalfLifeMs.default,
    wpmWindowS: config?.wpmWindowS ?? SCREEN_LIMITS.wpmWindowS.default,
    enabledPages: enabled,
    disabledPages: disabled,
    currentPage:
      config === undefined
        ? undefined
        : resolveCurrentPage(config.page, enabled),
    selectedStyle: findVuStyle(config?.vuStyleId) ?? VU_STYLES[0],
  };
}
