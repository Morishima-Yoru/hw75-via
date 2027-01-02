import {expect, test} from 'bun:test';
import {screenCodec} from '../src/utils/zmkx-screen-codec';
import {
  DEFAULT_SCREEN_PAGE,
  MIN_ENABLED_SCREEN_PAGES,
  PAGE_VU,
  SCREEN_PAGE_METADATA,
  isScreenPageLayoutValid,
  isScreenPageOrder,
  packScreenPages,
  parseScreenPages,
  resolveCurrentPage,
  screenPageHint,
  screenPageLabel,
  splitScreenPages,
  validateScreenPageLayout,
} from '../src/utils/screen-pages';
import {
  isScreenPageOrder as schemaIsScreenPageOrder,
  parseScreenPages as schemaParseScreenPages,
} from '../src/utils/zmkx-schema';
import {SCREEN_PAGES, type ScreenPage} from '../src/utils/zmkx-types';
import {pbBytes, pbUint, replyBody} from './zmkx-test-helpers';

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

test('describes every screen page and falls back for unknown pages', () => {
  expect(SCREEN_PAGE_METADATA).toEqual([
    {
      value: 0,
      label: 'Knob Functions',
      hint: 'Shows the active layer and knob functions.',
    },
    {value: 1, label: 'VU Meter'},
    {value: 2, label: 'Pet', hint: 'Shows the typing pet.'},
  ]);
  expect(SCREEN_PAGE_METADATA.map((meta) => meta.value)).toEqual([
    ...SCREEN_PAGES,
  ]);
  expect(PAGE_VU).toBe(1);
  expect(screenPageLabel(0)).toBe('Knob Functions');
  expect(screenPageHint(0)).toBe('Shows the active layer and knob functions.');
  expect(screenPageLabel(1)).toBe('VU Meter');
  expect(screenPageHint(1)).toBe('');
  expect(screenPageLabel(2)).toBe('Pet');
  expect(screenPageHint(2)).toBe('Shows the typing pet.');
  expect(screenPageLabel(9)).toBe('Page 9');
  expect(screenPageHint(9)).toBe('');
});

test('parses unique screen page lists and validates full permutations', () => {
  expect(parseScreenPages([2, 0])).toEqual([2, 0]);
  expect(parseScreenPages([])).toEqual([]);
  expect(parseScreenPages([1, 1])).toBeUndefined();
  expect(parseScreenPages([0, 3])).toBeUndefined();
  expect(parseScreenPages('not a list')).toBeUndefined();
  expect(isScreenPageOrder([0, 1, 2])).toBe(true);
  expect(isScreenPageOrder([2, 0, 1])).toBe(true);
  expect(isScreenPageOrder([0, 1])).toBe(false);
  expect(isScreenPageOrder([0, 1, 1])).toBe(false);
  expect(isScreenPageOrder([0, 1, 3])).toBe(false);
});

test('schema re-exports the screen page validators', () => {
  expect(schemaParseScreenPages([2, 0])).toEqual([2, 0]);
  expect(schemaIsScreenPageOrder([0, 1, 2])).toBe(true);
});

test('validates persisted layouts with defaults and rejects invalid rules', () => {
  expect(validateScreenPageLayout(undefined, undefined)).toEqual({
    ok: true,
    layout: {pageOrder: [0, 1, 2], pageDisabled: []},
  });
  expect(validateScreenPageLayout([2, 0, 1], undefined)).toEqual({
    ok: true,
    layout: {pageOrder: [2, 0, 1], pageDisabled: []},
  });
  expect(validateScreenPageLayout(undefined, [1])).toEqual({
    ok: true,
    layout: {pageOrder: [0, 1, 2], pageDisabled: [1]},
  });
  expect(validateScreenPageLayout([2, 0, 1], [0])).toEqual({
    ok: true,
    layout: {pageOrder: [2, 0, 1], pageDisabled: [0]},
  });
  expect(validateScreenPageLayout([0, 1], []).ok).toBe(false);
  expect(validateScreenPageLayout([0, 1, 1], []).ok).toBe(false);
  expect(validateScreenPageLayout([0, 1, 3], []).ok).toBe(false);
  expect(validateScreenPageLayout([0, 1, 2], [1, 1]).ok).toBe(false);
  expect(validateScreenPageLayout([0, 1, 2], [3]).ok).toBe(false);
  expect(validateScreenPageLayout([0, 1, 2], [0, 1, 2]).ok).toBe(false);
});

test('reports why a persisted layout is rejected', () => {
  expect(validateScreenPageLayout([0, 1], [])).toEqual({
    ok: false,
    error: 'order',
  });
  expect(validateScreenPageLayout([0, 1, 2], [1, 1])).toEqual({
    ok: false,
    error: 'disabled',
  });
  expect(validateScreenPageLayout([0, 1, 2], [3])).toEqual({
    ok: false,
    error: 'disabled',
  });
  expect(validateScreenPageLayout([0, 1, 2], [0, 1, 2])).toEqual({
    ok: false,
    error: 'empty',
  });
  expect(validateScreenPageLayout([2, 0, 1], [1])).toEqual({
    ok: true,
    layout: {pageOrder: [2, 0, 1], pageDisabled: [1]},
  });
});

test('round-trips packed pages through layout validation', () => {
  const update = packScreenPages([2, 0], [1]);
  const result = validateScreenPageLayout(update.pageOrder, update.pageDisabled);

  expect(result).toEqual({ok: true, layout: update});
  const layout = result.ok ? result.layout : undefined;
  expect(splitScreenPages(layout?.pageOrder, layout?.pageDisabled)).toEqual({
    enabled: [2, 0],
    disabled: [1],
  });
});

test('falls back to the default page only when no page is enabled', () => {
  expect(DEFAULT_SCREEN_PAGE).toBe(SCREEN_PAGES[0]);
  expect(resolveCurrentPage(undefined, [])).toBe(DEFAULT_SCREEN_PAGE);
  expect(resolveCurrentPage(1, [])).toBe(DEFAULT_SCREEN_PAGE);
  expect(resolveCurrentPage(2, [1, 2])).toBe(2);
  expect(resolveCurrentPage(0, [1, 2])).toBe(1);
  expect(resolveCurrentPage(undefined, [2, 0])).toBe(2);
});

const screenFields = [
  ...pbUint(1, 500),
  ...pbUint(2, 400),
  ...pbUint(3, 5),
  ...pbUint(4, 1),
];

function screenReply(...extraFields: number[]) {
  return Uint8Array.from(replyBody(13, 11, [...screenFields, ...extraFields]));
}

test('codec defaults missing page layout fields in replies', () => {
  expect(screenCodec.readConfigReply(screenReply())).toEqual({
    longPressMs: 500,
    heatHalfLifeMs: 400,
    wpmWindowS: 5,
    page: 1,
    pageOrder: [0, 1, 2],
    pageDisabled: [],
  });
});

test('codec decodes and encodes valid page layouts', () => {
  expect(
    screenCodec.readConfigReply(
      screenReply(...pbBytes(7, [2, 0, 1]), ...pbBytes(8, [0])),
    ),
  ).toEqual({
    longPressMs: 500,
    heatHalfLifeMs: 400,
    wpmWindowS: 5,
    page: 1,
    pageOrder: [2, 0, 1],
    pageDisabled: [0],
  });
  expect([
    ...screenCodec.setConfigRequest({pageOrder: [2, 0, 1], pageDisabled: [1]}),
  ]).toEqual([12, 8, 14, 82, 8, 56, 2, 56, 0, 56, 1, 64, 1]);
  expect(() => screenCodec.setConfigRequest({pageDisabled: [1]})).not.toThrow();
});

test('codec rejects invalid page layouts in replies', () => {
  const invalidReplies = [
    screenReply(...pbUint(7, 0), ...pbUint(7, 0), ...pbUint(7, 1)),
    screenReply(...pbUint(7, 0), ...pbUint(7, 1)),
    screenReply(...pbUint(7, 0), ...pbUint(7, 1), ...pbUint(7, 3)),
    screenReply(...pbBytes(7, [2, 0, 1]), ...pbUint(8, 0), ...pbUint(8, 0)),
    screenReply(...pbBytes(7, [2, 0, 1]), ...pbUint(8, 3)),
    screenReply(
      ...pbBytes(7, [2, 0, 1]),
      ...pbUint(8, 0),
      ...pbUint(8, 1),
      ...pbUint(8, 2),
    ),
    screenReply(...pbBytes(7, [2, 0, 1]), ...pbUint(8, 1)),
  ];
  for (const reply of invalidReplies) {
    expect(() => screenCodec.readConfigReply(reply)).toThrow('Invalid reply');
  }
});

test('codec rejects invalid page layouts when encoding', () => {
  expect(() => screenCodec.setConfigRequest({pageOrder: [0, 1]})).toThrow(
    'Invalid screen page order.',
  );
  expect(() => screenCodec.setConfigRequest({pageOrder: [0, 1, 1]})).toThrow(
    'Invalid screen page order.',
  );
  expect(() =>
    screenCodec.setConfigRequest({pageOrder: [0, 1, 3] as ScreenPage[]}),
  ).toThrow('Invalid screen page order.');
  expect(() =>
    screenCodec.setConfigRequest({
      pageOrder: [0, 1, 2],
      pageDisabled: [1, 1],
    }),
  ).toThrow('Invalid screen page disabled list.');
  expect(() =>
    screenCodec.setConfigRequest({
      pageDisabled: [3] as unknown as ScreenPage[],
    }),
  ).toThrow('Invalid screen page disabled list.');
  expect(() => screenCodec.setConfigRequest({pageDisabled: [0, 1, 2]})).toThrow(
    'At least one screen page must be enabled.',
  );
});
