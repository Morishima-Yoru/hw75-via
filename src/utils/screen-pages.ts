import {SCREEN_PAGES, type ScreenPage} from './zmkx-types';

export type ScreenPageLayout = {
  enabled: ScreenPage[];
  disabled: ScreenPage[];
};

export type ScreenPageLayoutUpdate = {
  pageOrder: ScreenPage[];
  pageDisabled: ScreenPage[];
};

export const MIN_ENABLED_SCREEN_PAGES = 1;

export function splitScreenPages(
  pageOrder: readonly ScreenPage[] = SCREEN_PAGES,
  pageDisabled: readonly ScreenPage[] = [],
): ScreenPageLayout {
  const disabled = new Set(pageDisabled);
  return {
    enabled: pageOrder.filter((page) => !disabled.has(page)),
    disabled: pageOrder.filter((page) => disabled.has(page)),
  };
}

export function isScreenPageLayoutValid(
  enabled: readonly ScreenPage[],
): boolean {
  return enabled.length >= MIN_ENABLED_SCREEN_PAGES;
}

export function packScreenPages(
  enabled: readonly ScreenPage[],
  disabled: readonly ScreenPage[],
): ScreenPageLayoutUpdate {
  return {
    pageOrder: [...enabled, ...disabled],
    pageDisabled: [...disabled],
  };
}

export function resolveCurrentPage(
  page: ScreenPage | undefined,
  enabled: readonly ScreenPage[],
): ScreenPage {
  if (page !== undefined && enabled.includes(page)) return page;
  return enabled[0] ?? 0;
}
