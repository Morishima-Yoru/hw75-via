import {useMemo} from 'react';
import {useAppSelector} from 'src/store/hooks';
import {
  getBasicKeyToByte,
  getSelectedDefinition,
} from 'src/store/definitionsSlice';
import {getSelectedConnectedDevice} from 'src/store/devicesSlice';
import {getIsMacroFeatureSupported, getMacroCount} from 'src/store/macrosSlice';
import {getHostKeyboardLayout} from 'src/store/settingsSlice';
import {keymapExtras} from 'src/utils/keymap-extras';
import {buildKeycodeCatalog} from 'src/utils/keycode-picker';

export function useKeycodeChooserData() {
  const selectedDefinition = useAppSelector(getSelectedDefinition);
  const selectedDevice = useAppSelector(getSelectedConnectedDevice);
  const {basicKeyToByte} = useAppSelector(getBasicKeyToByte);
  const macroCount = useAppSelector(getMacroCount);
  const macrosSupported = useAppSelector(getIsMacroFeatureSupported);
  const hostKeyboardLayout = useAppSelector(getHostKeyboardLayout);
  const catalog = useMemo(
    () =>
      buildKeycodeCatalog(
        basicKeyToByte,
        macroCount,
        selectedDefinition,
        selectedDevice?.protocol,
      ),
    [basicKeyToByte, macroCount, selectedDefinition, selectedDevice],
  );
  return {
    catalog,
    basicKeyToByte,
    macrosSupported,
    keycodeLUT: keymapExtras[hostKeyboardLayout]?.keycodeLUT,
    selectedDefinition,
    selectedDevice,
  };
}
