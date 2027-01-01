import {getByteForCode, keycodeInMaster, type IKeycodeMenu} from './key';

export type KeycodePicker = {
  selectedKeycode?: number;
  isKeycodeEnabled?: (keycode: number) => boolean;
  onSelectKeycode: (keycode: number) => void;
};

const PICKER_EXCLUDED_CATEGORIES = new Set([
  'custom',
  'lighting',
  'qmk_lighting',
]);

export function getPickerKeycodeMenus<T extends IKeycodeMenu>(menus: T[]): T[] {
  return menus.filter(({id}) => !PICKER_EXCLUDED_CATEGORIES.has(id));
}

function keycodeValue(
  code: string,
  basicKeyToByte: Record<string, number>,
): number | undefined {
  if (!keycodeInMaster(code, basicKeyToByte)) return undefined;
  try {
    return getByteForCode(code, basicKeyToByte);
  } catch {
    return undefined;
  }
}

export function isPickerKeycodeEnabled(
  code: string,
  basicKeyToByte: Record<string, number>,
  picker?: KeycodePicker,
) {
  const value = keycodeValue(code, basicKeyToByte);
  return (
    value !== undefined &&
    (!picker?.isKeycodeEnabled || picker.isKeycodeEnabled(value))
  );
}

export function selectPickerKeycode(
  code: string,
  basicKeyToByte: Record<string, number>,
  picker: KeycodePicker | undefined,
  updateKey: (value: number) => void,
) {
  const value = keycodeValue(code, basicKeyToByte);
  if (
    value === undefined ||
    (picker?.isKeycodeEnabled && !picker.isKeycodeEnabled(value))
  ) {
    return false;
  }
  if (picker) {
    picker.onSelectKeycode(value);
  } else {
    updateKey(value);
  }
  return true;
}
