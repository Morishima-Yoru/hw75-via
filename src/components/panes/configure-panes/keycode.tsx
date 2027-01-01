import {FC, useEffect} from 'react';
import {title, component} from '../../icons/keyboard';
import * as EncoderPane from './encoder';
import {useAppDispatch, useAppSelector} from 'src/store/hooks';
import {getSelectedKeyDefinitions} from 'src/store/definitionsSlice';
import {
  getSelectedKey,
  getSelectedKeymap,
  updateKey as updateKeyAction,
  updateSelectedKey,
} from 'src/store/keymapSlice';
import {
  disableGlobalHotKeys,
  enableGlobalHotKeys,
  getDisableFastRemap,
} from 'src/store/settingsSlice';
import {getNextKey} from 'src/utils/keyboard-rendering';
import type {KeycodePicker} from 'src/utils/keycode-picker';
import {KeycodeChooser} from './keycode-chooser';
import {useKeycodeChooserData} from './keycode-chooser-data';

export const Pane: FC = () => {
  const selectedKey = useAppSelector(getSelectedKey);
  const dispatch = useAppDispatch();
  const keys = useAppSelector(getSelectedKeyDefinitions);
  useEffect(
    () => () => {
      dispatch(updateSelectedKey(null));
    },
    [],
  ); // componentWillUnmount equiv

  if (selectedKey !== null && keys[selectedKey].ei !== undefined) {
    return <EncoderPane.Pane />;
  }
  return <KeycodePane />;
};

export const KeycodePane: FC<{picker?: KeycodePicker}> = ({picker}) => {
  const dispatch = useAppDispatch();
  const matrixKeycodes = useAppSelector(getSelectedKeymap);
  const selectedKey = useAppSelector(getSelectedKey);
  const disableFastRemap = useAppSelector(getDisableFastRemap);
  const selectedKeyDefinitions = useAppSelector(getSelectedKeyDefinitions);
  const {
    catalog,
    basicKeyToByte,
    macrosSupported,
    keycodeLUT,
    selectedDefinition,
    selectedDevice,
  } = useKeycodeChooserData();

  if (!picker && (!selectedDefinition || !selectedDevice || !matrixKeycodes)) {
    return null;
  }

  const updateKey = (value: number) => {
    if (selectedKey !== null) {
      dispatch(updateKeyAction(selectedKey, value));
      dispatch(
        updateSelectedKey(
          disableFastRemap || !selectedKeyDefinitions
            ? null
            : getNextKey(selectedKey, selectedKeyDefinitions),
        ),
      );
    }
  };

  const selectedKeycode = picker
    ? picker.selectedKeycode
    : selectedKey !== null
      ? matrixKeycodes?.[selectedKey]
      : undefined;

  return (
    <KeycodeChooser
      catalog={catalog}
      basicKeyToByte={basicKeyToByte}
      selectedKeycode={selectedKeycode}
      isKeycodeEnabled={picker?.isKeycodeEnabled}
      onSelect={picker ? picker.onSelectKeycode : updateKey}
      macrosSupported={macrosSupported}
      keycodeLUT={keycodeLUT}
      canEnterCustomKeycode={Boolean(picker) || selectedKey !== null}
      onCustomKeycodeModalOpen={() => dispatch(disableGlobalHotKeys())}
      onCustomKeycodeModalClose={() => dispatch(enableGlobalHotKeys())}
    />
  );
};

export const Icon = component;
export const Title = title;
