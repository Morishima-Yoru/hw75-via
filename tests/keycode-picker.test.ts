import {expect, test} from 'bun:test';
import {
  getPickerKeycodeMenus,
  isPickerKeycodeEnabled,
  selectPickerKeycode,
} from '../src/utils/keycode-picker';

const basicKeyToByte = {KC_A: 0x04, KC_B: 0x05};

test('filters picker menus to categories available without a keyboard', () => {
  const menus = ['basic', 'custom', 'lighting', 'qmk_lighting', 'media'].map(
    (id) => ({id, label: id, keycodes: []}),
  );
  expect(getPickerKeycodeMenus(menus).map(({id}) => id)).toEqual([
    'basic',
    'media',
  ]);
});

test('validates and dispatches picker keycodes through the adapter', () => {
  expect(isPickerKeycodeEnabled('KC_A', basicKeyToByte)).toBe(true);
  expect(isPickerKeycodeEnabled('KC_C', basicKeyToByte)).toBe(false);
  expect(
    isPickerKeycodeEnabled('KC_A', basicKeyToByte, {
      isKeycodeEnabled: () => false,
      onSelectKeycode: () => {},
    }),
  ).toBe(false);

  const selected: number[] = [];
  const picker = {
    isKeycodeEnabled: (code: number) => code === 0x04,
    onSelectKeycode: (code: number) => selected.push(code),
  };
  expect(selectPickerKeycode('KC_A', basicKeyToByte, picker, () => {})).toBe(
    true,
  );
  expect(selectPickerKeycode('KC_B', basicKeyToByte, picker, () => {})).toBe(
    false,
  );
  expect(selected).toEqual([0x04]);

  const edited: number[] = [];
  expect(
    selectPickerKeycode('KC_B', basicKeyToByte, undefined, (code) =>
      edited.push(code),
    ),
  ).toBe(true);
  expect(edited).toEqual([0x05]);
});
