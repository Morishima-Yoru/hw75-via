import {SCREEN_PAGES, type ScreenPage} from './zmkx-types';

export type ScreenPageLayout = {
  enabled: ScreenPage[];
  disabled: ScreenPage[];
};

export type ScreenPageLayoutUpdate = {
  pageOrder: ScreenPage[];
  pageDisabled: ScreenPage[];
};

export type ScreenPageMetadata = {
  readonly value: ScreenPage;
  readonly label: string;
  readonly hint?: string;
};

export type ScreenPageLayoutError = 'order' | 'disabled' | 'empty';

export type ScreenPageLayoutResult =
  | {ok: true; layout: ScreenPageLayoutUpdate}
  | {ok: false; error: ScreenPageLayoutError};

export const MIN_ENABLED_SCREEN_PAGES = 1;

export const DEFAULT_SCREEN_PAGE: ScreenPage = SCREEN_PAGES[0];

export const PAGE_VU: ScreenPage = 1;

export const SCREEN_PAGE_METADATA: readonly ScreenPageMetadata[] = [
  {
    value: 0,
    label: 'Knob Functions',
    hint: 'Shows the active layer and knob functions.',
  },
  {value: 1, label: 'VU Meter'},
  {value: 2, label: 'Pet', hint: 'Shows the typing pet.'},
];

const SCREEN_PAGE_METADATA_BY_PAGE = new Map<number, ScreenPageMetadata>(
  SCREEN_PAGE_METADATA.map((metadata) => [metadata.value, metadata] as const),
);

export function screenPageLabel(page: number): string {
  return SCREEN_PAGE_METADATA_BY_PAGE.get(page)?.label ?? `Page ${page}`;
}

export function screenPageHint(page: number): string {
  return SCREEN_PAGE_METADATA_BY_PAGE.get(page)?.hint ?? '';
}

export function isScreenPage(value: unknown): value is ScreenPage {
  return (SCREEN_PAGES as readonly unknown[]).includes(value);
}

export function parseScreenPages(value: unknown): ScreenPage[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const pages: ScreenPage[] = [];
  const seen = new Set<number>();
  for (const page of value) {
    if (!isScreenPage(page) || seen.has(page)) return undefined;
    seen.add(page);
    pages.push(page);
  }
  return pages;
}

export function isScreenPageOrder(value: unknown): value is ScreenPage[] {
  const pages = parseScreenPages(value);
  return pages !== undefined && pages.length === SCREEN_PAGES.length;
}

export function isScreenPageLayoutValid(
  enabled: readonly ScreenPage[],
): boolean {
  return enabled.length >= MIN_ENABLED_SCREEN_PAGES;
}

/**
 * Validates a persisted screen page layout.
 *
 * Missing fields fall back to the firmware defaults (natural page order with
 * no disabled pages). A provided order must be a full permutation of
 * `SCREEN_PAGES`; a provided disabled list must be unique, known pages and
 * must leave at least one page enabled.
 */
export function validateScreenPageLayout(
  pageOrder: unknown,
  pageDisabled: unknown,
): ScreenPageLayoutResult {
  let order: ScreenPage[];
  if (pageOrder === undefined) {
    order = [...SCREEN_PAGES];
  } else if (isScreenPageOrder(pageOrder)) {
    order = pageOrder;
  } else {
    return {ok: false, error: 'order'};
  }

  let disabled: ScreenPage[] = [];
  if (pageDisabled !== undefined) {
    const parsed = parseScreenPages(pageDisabled);
    if (!parsed) return {ok: false, error: 'disabled'};
    disabled = parsed;
  }

  const {enabled} = splitScreenPages(order, disabled);
  if (!isScreenPageLayoutValid(enabled)) {
    return {ok: false, error: 'empty'};
  }

  return {ok: true, layout: {pageOrder: order, pageDisabled: disabled}};
}

export function parseScreenPageLayout(
  pageOrder: unknown,
  pageDisabled: unknown,
): ScreenPageLayoutUpdate | undefined {
  const result = validateScreenPageLayout(pageOrder, pageDisabled);
  return result.ok ? result.layout : undefined;
}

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

export function packScreenPages(
  enabled: readonly ScreenPage[],
  disabled: readonly ScreenPage[],
): ScreenPageLayoutUpdate {
  return {
    pageOrder: [...enabled, ...disabled],
    pageDisabled: [...disabled],
  };
}

/**
 * Resolves the page shown for the current configuration.
 *
 * A configured page is kept only while it is enabled; otherwise the first
 * enabled page takes over. When no page is enabled (an invalid or empty
 * layout), the explicit safe fallback is `DEFAULT_SCREEN_PAGE`.
 */
export function resolveCurrentPage(
  page: ScreenPage | undefined,
  enabled: readonly ScreenPage[],
): ScreenPage {
  if (page !== undefined && enabled.includes(page)) return page;
  return enabled.find(isScreenPage) ?? DEFAULT_SCREEN_PAGE;
}
