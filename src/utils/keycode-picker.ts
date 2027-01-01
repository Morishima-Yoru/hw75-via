import {
  categoriesForKeycodeModule,
  getByteForCode,
  getKeycodes,
  getOtherMenu,
  getQMKLightingKeycodes,
  keycodeInMaster,
  type IKeycodeMenu,
} from './key';
import {
  KeycodeType,
  getLightingDefinition,
  isVIADefinitionV2,
  isVIADefinitionV3,
  type CustomKeycode,
  type VIADefinitionV2,
  type VIADefinitionV3,
} from '@the-via/reader';

export type KeycodePicker = {
  selectedKeycode?: number;
  isKeycodeEnabled?: (keycode: number) => boolean;
  onSelectKeycode: (keycode: number) => void;
};

export type KeycodeCatalog = {
  categories: IKeycodeMenu[];
  menus: IKeycodeMenu[];
  customKeycodes?: CustomKeycode[];
};

const PICKER_EXCLUDED_CATEGORIES = new Set([
  'custom',
  'lighting',
  'qmk_lighting',
]);

const maybeFilter = <M extends Function>(maybe: boolean, filter: M) =>
  maybe ? () => true : filter;

export function getPickerKeycodeMenus<T extends IKeycodeMenu>(menus: T[]): T[] {
  return menus.filter(({id}) => !PICKER_EXCLUDED_CATEGORIES.has(id));
}

export function generateKeycodeCategories(
  basicKeyToByte: Record<string, number>,
  numMacros = 16,
): IKeycodeMenu[] {
  return getKeycodes(numMacros).concat(getOtherMenu(basicKeyToByte));
}

function getCustomKeycodes(
  definition?: VIADefinitionV2 | VIADefinitionV3 | null,
): CustomKeycode[] | undefined {
  return definition &&
    (isVIADefinitionV2(definition) || isVIADefinitionV3(definition))
    ? definition.customKeycodes
    : undefined;
}

export function getEnabledKeycodeMenus(
  categories: IKeycodeMenu[],
  definition?: VIADefinitionV2 | VIADefinitionV3 | null,
  protocol?: number,
): IKeycodeMenu[] {
  if (!definition || protocol === undefined) {
    return getPickerKeycodeMenus(categories);
  }
  if (isVIADefinitionV3(definition)) {
    return getEnabledMenusV3(categories, definition);
  }
  const {lighting, customKeycodes} = definition;
  const {keycodes} = getLightingDefinition(lighting);
  return categories
    .filter(
      maybeFilter(
        keycodes === KeycodeType.QMK,
        ({id}) => id !== 'qmk_lighting',
      ),
    )
    .filter(
      maybeFilter(keycodes === KeycodeType.WT, ({id}) => id !== 'lighting'),
    )
    .filter(
      maybeFilter(
        typeof customKeycodes !== 'undefined',
        ({id}) => id !== 'custom',
      ),
    );
}

function getEnabledMenusV3(
  categories: IKeycodeMenu[],
  definition: VIADefinitionV3,
): IKeycodeMenu[] {
  const keycodes = ['default' as const, ...(definition.keycodes || [])];
  const allowedKeycodes = keycodes.flatMap((keycodeName) =>
    categoriesForKeycodeModule(keycodeName),
  );
  if ((definition.customKeycodes || []).length !== 0) {
    allowedKeycodes.push('custom');
  }
  return categories.filter((category) => allowedKeycodes.includes(category.id));
}

export function buildKeycodeCatalog(
  basicKeyToByte: Record<string, number>,
  numMacros: number,
  definition?: VIADefinitionV2 | VIADefinitionV3 | null,
  protocol?: number,
): KeycodeCatalog {
  const categories = generateKeycodeCategories(basicKeyToByte, numMacros).map(
    (category) =>
      category.id === 'qmk_lighting' && definition && protocol !== undefined
        ? {
            ...category,
            keycodes: getQMKLightingKeycodes(definition, protocol),
          }
        : category,
  );
  return {
    categories,
    menus: getEnabledKeycodeMenus(categories, definition, protocol),
    customKeycodes: getCustomKeycodes(definition),
  };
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

export function isChooserKeycodeEnabled(
  code: string,
  basicKeyToByte: Record<string, number>,
  isKeycodeEnabled?: (keycode: number) => boolean,
) {
  const value = keycodeValue(code, basicKeyToByte);
  return value !== undefined && (!isKeycodeEnabled || isKeycodeEnabled(value));
}

export function isPickerKeycodeEnabled(
  code: string,
  basicKeyToByte: Record<string, number>,
  picker?: KeycodePicker,
) {
  return isChooserKeycodeEnabled(
    code,
    basicKeyToByte,
    picker?.isKeycodeEnabled,
  );
}

export function selectChooserKeycode(
  code: string,
  basicKeyToByte: Record<string, number>,
  options: {
    isKeycodeEnabled?: (keycode: number) => boolean;
    onSelect: (keycode: number) => void;
  },
) {
  const value = keycodeValue(code, basicKeyToByte);
  if (
    value === undefined ||
    (options.isKeycodeEnabled && !options.isKeycodeEnabled(value))
  ) {
    return false;
  }
  options.onSelect(value);
  return true;
}

export function selectPickerKeycode(
  code: string,
  basicKeyToByte: Record<string, number>,
  picker: KeycodePicker | undefined,
  updateKey: (value: number) => void,
) {
  return selectChooserKeycode(code, basicKeyToByte, {
    isKeycodeEnabled: picker?.isKeycodeEnabled,
    onSelect: picker ? picker.onSelectKeycode : updateKey,
  });
}
