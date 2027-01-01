import {expect, test} from 'bun:test';
import {
  BuiltInKeycodeModule,
  type VIADefinitionV2,
  type VIADefinitionV3,
} from '@the-via/reader';
import {getQMKLightingKeycodes, type IKeycodeMenu} from '../src/utils/key';
import {
  buildKeycodeCatalog,
  getEnabledKeycodeMenus,
  isChooserKeycodeEnabled,
  selectChooserKeycode,
} from '../src/utils/keycode-picker';

const basicKeyToByte = {KC_A: 0x04, KC_B: 0x05};

const menu = (id: string): IKeycodeMenu => ({id, label: id, keycodes: []});

const layout = {
  width: 1,
  height: 1,
  keys: [
    {
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      row: 0,
      col: 0,
      r: 0,
      rx: 0,
      ry: 0,
      d: true,
      color: 'alpha',
    },
  ],
  optionKeys: {},
};

const customKeycodes = [{name: 'Custom', title: 'Custom'}];

function v2Definition(
  lighting: VIADefinitionV2['lighting'],
  options: {customKeycodes?: typeof customKeycodes} = {},
) {
  return {
    name: 'Test',
    vendorProductId: 1,
    lighting,
    matrix: {rows: 1, cols: 1},
    ...options,
    layouts: layout,
  } as unknown as VIADefinitionV2;
}

function v3Definition(options: {customKeycodes?: typeof customKeycodes} = {}) {
  return {
    name: 'Test',
    vendorProductId: 1,
    firmwareVersion: 1,
    matrix: {rows: 1, cols: 1},
    menus: [],
    keycodes: [BuiltInKeycodeModule.QMKLighting],
    ...options,
    layouts: layout,
  } as unknown as VIADefinitionV3;
}

test('builds a picker catalog without a definition', () => {
  const catalog = buildKeycodeCatalog(basicKeyToByte, 1);

  expect(catalog.categories.some(({id}) => id === 'qmk_lighting')).toBe(true);
  expect(catalog.menus.some(({id}) => id === 'basic')).toBe(true);
  expect(catalog.menus.some(({id}) => id === 'custom')).toBe(false);
  expect(catalog.menus.some(({id}) => id === 'qmk_lighting')).toBe(false);
  expect(catalog.customKeycodes).toBeUndefined();
});

test('builds a definition catalog with qmk lighting keycodes and custom keys', () => {
  const definition = v3Definition({customKeycodes});
  const catalog = buildKeycodeCatalog(basicKeyToByte, 1, definition, 12);

  expect(
    catalog.categories.find(({id}) => id === 'qmk_lighting')?.keycodes,
  ).toEqual(getQMKLightingKeycodes(definition, 12));
  expect(catalog.menus.map(({id}) => id)).toContain('qmk_lighting');
  expect(catalog.menus.map(({id}) => id)).toContain('custom');
  expect(catalog.customKeycodes).toEqual(customKeycodes);
});

test('filters V2 enabled menus by lighting and custom keycodes', () => {
  const categories = [
    menu('basic'),
    menu('qmk_lighting'),
    menu('lighting'),
    menu('custom'),
  ];

  expect(
    getEnabledKeycodeMenus(categories, v2Definition('none'), 9).map(
      ({id}) => id,
    ),
  ).toEqual(['basic']);
  expect(
    getEnabledKeycodeMenus(
      categories,
      v2Definition('qmk_backlight', {customKeycodes}),
      9,
    ).map(({id}) => id),
  ).toEqual(['basic', 'qmk_lighting', 'custom']);
  expect(
    getEnabledKeycodeMenus(
      categories,
      v2Definition('wt_rgb_backlight', {customKeycodes}),
      9,
    ).map(({id}) => id),
  ).toEqual(['basic', 'lighting', 'custom']);
  expect(
    getEnabledKeycodeMenus(
      categories,
      v2Definition('none', {customKeycodes}),
      9,
    ).map(({id}) => id),
  ).toEqual(['basic', 'custom']);
});

test('falls back to picker menus without a definition or device protocol', () => {
  const categories = [
    menu('basic'),
    menu('qmk_lighting'),
    menu('lighting'),
    menu('custom'),
  ];

  expect(
    getEnabledKeycodeMenus(
      categories,
      v2Definition('qmk_backlight', {customKeycodes}),
      undefined,
    ).map(({id}) => id),
  ).toEqual(['basic']);
  expect(
    getEnabledKeycodeMenus(categories, undefined, 9).map(({id}) => id),
  ).toEqual(['basic']);
});

test('filters V3 enabled menus by keycode modules and custom keycodes', () => {
  const categories = [
    menu('basic'),
    menu('qmk_lighting'),
    menu('wt_lighting'),
    menu('custom'),
    menu('other'),
  ];

  expect(
    getEnabledKeycodeMenus(categories, v3Definition({customKeycodes}), 9).map(
      ({id}) => id,
    ),
  ).toEqual(['basic', 'qmk_lighting', 'custom']);
  expect(
    getEnabledKeycodeMenus(categories, v3Definition(), 9).map(({id}) => id),
  ).toEqual(['basic', 'qmk_lighting']);
});

test('evaluates chooser selectability against dictionary and predicate', () => {
  expect(isChooserKeycodeEnabled('KC_A', basicKeyToByte)).toBe(true);
  expect(isChooserKeycodeEnabled('KC_C', basicKeyToByte)).toBe(false);
  expect(isChooserKeycodeEnabled('KC_A', basicKeyToByte, () => false)).toBe(
    false,
  );
  expect(
    isChooserKeycodeEnabled('KC_A', basicKeyToByte, (code) => code === 0x04),
  ).toBe(true);
});

test('dispatches selectable chooser keycodes through onSelect only', () => {
  const selected: number[] = [];
  const onSelect = (code: number) => selected.push(code);

  expect(selectChooserKeycode('KC_A', basicKeyToByte, {onSelect})).toBe(true);
  expect(
    selectChooserKeycode('KC_B', basicKeyToByte, {
      isKeycodeEnabled: () => false,
      onSelect,
    }),
  ).toBe(false);
  expect(selectChooserKeycode('KC_C', basicKeyToByte, {onSelect})).toBe(false);
  expect(selected).toEqual([0x04]);
});
