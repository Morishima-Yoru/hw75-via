import {useEffect} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import {useAppDispatch} from 'src/store/hooks';
import {
  disableGlobalHotKeys,
  enableGlobalHotKeys,
} from 'src/store/settingsSlice';
import {isKeybindKeycode} from 'src/utils/knob-keycode-format';
import {KNOB_ICONS} from 'src/utils/knob-icons';
import {KeycodeChooser} from './configure-panes/keycode-chooser';
import {useKeycodeChooserData} from './configure-panes/keycode-chooser-data';
import {KnobIconGlyph, SmallButton} from './dynamic-ui';

const PickerOverlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgb(0 0 0 / 55%);
`;

const PickerDialog = styled.div`
  display: flex;
  flex-direction: column;
  width: min(1000px, 100%);
  height: min(720px, 88vh);
  overflow: hidden;
  border: 1px solid var(--border_color_cell);
  border-radius: 8px;
  background: var(--bg_control);
  color: var(--color_label-highlighted);
`;

const PickerHeader = styled.div`
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border_color_cell);
`;

const PickerBody = styled.div`
  display: grid;
  flex: 1;
  grid-template-columns: min-content minmax(0, 1fr);
  min-height: 0;
  overflow: hidden;
`;

const PickerNotice = styled.div`
  padding: 10px 16px;
  color: var(--color_error, #d15e5e);
  font-size: 14px;
`;

const IconPickerDialog = styled(PickerDialog)`
  width: min(900px, 100%);
  height: min(680px, 86vh);
`;

const IconPickerBody = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 16px;
`;

const IconPickerGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 8px;
`;

const IconChoice = styled.button<{$active?: boolean}>`
  display: grid;
  gap: 5px;
  justify-items: center;
  padding: 8px 4px;
  border: 1px solid
    ${({$active}) =>
      $active ? 'var(--color_accent)' : 'var(--border_color_cell)'};
  border-radius: 6px;
  background: ${({$active}) =>
    $active ? 'var(--bg_outside-accent)' : 'transparent'};
  color: var(--color_label-highlighted);
  cursor: pointer;
  font-family: inherit;
  font-size: 11px;
  line-height: 1.2;
  text-align: center;

  &:hover,
  &:focus-visible {
    border-color: var(--color_accent);
  }
  &:focus-visible {
    outline: 2px solid var(--color_accent);
    outline-offset: 1px;
  }
`;

type PickerTarget = {
  layerId: number;
  field: 'keyUp' | 'keyDown';
};

function useEscapeToClose(onClose: () => void) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);
}

type KeycodePickerModalProps = {
  target: PickerTarget;
  selectedKeycode?: number;
  error: string;
  onSelect: (code: number) => void;
  onClose: () => void;
};

export function KeycodePickerModal({
  target,
  selectedKeycode,
  error,
  onSelect,
  onClose,
}: KeycodePickerModalProps) {
  const {t} = useTranslation();
  const dispatch = useAppDispatch();
  const {catalog, basicKeyToByte, macrosSupported, keycodeLUT} =
    useKeycodeChooserData();
  useEscapeToClose(onClose);

  return (
    <PickerOverlay
      role="dialog"
      aria-modal="true"
      aria-label={t('Choose keycode')}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <PickerDialog>
        <PickerHeader>
          <strong>
            {t('Choose keycode')} —{' '}
            {t(target.field === 'keyUp' ? 'Up key' : 'Down key')}
          </strong>
          <SmallButton type="button" onClick={onClose}>
            {t('Close')}
          </SmallButton>
        </PickerHeader>
        {error && <PickerNotice role="alert">{t(error)}</PickerNotice>}
        <PickerBody>
          <KeycodeChooser
            key={`${target.layerId}-${target.field}`}
            catalog={catalog}
            basicKeyToByte={basicKeyToByte}
            selectedKeycode={selectedKeycode}
            isKeycodeEnabled={isKeybindKeycode}
            onSelect={onSelect}
            macrosSupported={macrosSupported}
            keycodeLUT={keycodeLUT}
            canEnterCustomKeycode
            onCustomKeycodeModalOpen={() => dispatch(disableGlobalHotKeys())}
            onCustomKeycodeModalClose={() => dispatch(enableGlobalHotKeys())}
          />
        </PickerBody>
      </PickerDialog>
    </PickerOverlay>
  );
}

type IconPickerModalProps = {
  selectedIcon?: number;
  onSelect: (codepoint: number) => void;
  onClose: () => void;
};

export function IconPickerModal({
  selectedIcon,
  onSelect,
  onClose,
}: IconPickerModalProps) {
  const {t} = useTranslation();
  useEscapeToClose(onClose);

  return (
    <PickerOverlay
      role="dialog"
      aria-modal="true"
      aria-label={t('Choose icon')}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <IconPickerDialog>
        <PickerHeader>
          <strong>{t('Choose icon')}</strong>
          <SmallButton type="button" onClick={onClose}>
            {t('Close')}
          </SmallButton>
        </PickerHeader>
        <IconPickerBody>
          <IconPickerGrid>
            {KNOB_ICONS.map((icon) => (
              <IconChoice
                key={icon.codepoint}
                type="button"
                $active={selectedIcon === icon.codepoint}
                aria-pressed={selectedIcon === icon.codepoint}
                title={`${icon.label} (U+${icon.codepoint
                  .toString(16)
                  .toUpperCase()})`}
                onClick={() => onSelect(icon.codepoint)}
              >
                <KnobIconGlyph $size={22} aria-hidden="true">
                  {String.fromCodePoint(icon.codepoint)}
                </KnobIconGlyph>
                <span>{icon.label}</span>
              </IconChoice>
            ))}
          </IconPickerGrid>
        </IconPickerBody>
      </IconPickerDialog>
    </PickerOverlay>
  );
}
