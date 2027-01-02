import {FontAwesomeIcon} from '@fortawesome/react-fontawesome';
import {useEffect, type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import {useAppDispatch} from 'src/store/hooks';
import {
  disableGlobalHotKeys,
  enableGlobalHotKeys,
} from 'src/store/settingsSlice';
import {isKeybindKeycode} from 'src/utils/knob-keycode-format';
import {KNOB_ICONS} from 'src/utils/knob-icons';
import {knobIconFa} from 'src/utils/knob-icon-fa';
import type {KnobPickerTarget} from 'src/utils/knob-picker';
import {KeycodeChooser} from './configure-panes/keycode-chooser';
import {useKeycodeChooserData} from './configure-panes/keycode-chooser-data';
import {SmallButton} from './dynamic-ui';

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

const IconPickerDialog = styled(PickerDialog)`
  width: min(900px, 100%);
  height: min(680px, 86vh);
`;

const IconPickerBody = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 16px;
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, var(--color_label) 55%, transparent) transparent;

  &::-webkit-scrollbar {
    width: 10px;
    height: 10px;
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }

  &::-webkit-scrollbar-thumb {
    background: color-mix(in srgb, var(--color_label) 45%, transparent);
    border: 3px solid transparent;
    border-radius: 999px;
    background-clip: padding-box;
  }

  &::-webkit-scrollbar-thumb:hover {
    background: color-mix(in srgb, var(--color_label) 70%, transparent);
    border: 3px solid transparent;
    background-clip: padding-box;
  }

  &::-webkit-scrollbar-button,
  &::-webkit-scrollbar-corner {
    display: none;
    background: transparent;
  }
`;

const IconPickerGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 8px;
`;

const IconGlyph = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;

  svg {
    width: 20px;
    height: 20px;
  }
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

function useEscapeToClose(onClose: () => void) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);
}

type PickerModalProps = {
  ariaLabel: string;
  heading: ReactNode;
  variant?: 'keycode' | 'icon';
  onClose: () => void;
  children: ReactNode;
};

function PickerModal({
  ariaLabel,
  heading,
  variant = 'keycode',
  onClose,
  children,
}: PickerModalProps) {
  const {t} = useTranslation();
  useEscapeToClose(onClose);
  const Dialog = variant === 'icon' ? IconPickerDialog : PickerDialog;

  return (
    <PickerOverlay
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <Dialog>
        <PickerHeader>
          <strong>{heading}</strong>
          <SmallButton type="button" onClick={onClose}>
            {t('Close')}
          </SmallButton>
        </PickerHeader>
        {children}
      </Dialog>
    </PickerOverlay>
  );
}

type KeycodePickerModalProps = {
  target: KnobPickerTarget;
  selectedKeycode?: number;
  onSelect: (code: number) => void;
  onClose: () => void;
};

export function KeycodePickerModal({
  target,
  selectedKeycode,
  onSelect,
  onClose,
}: KeycodePickerModalProps) {
  const {t} = useTranslation();
  const dispatch = useAppDispatch();
  const {catalog, basicKeyToByte, macrosSupported, keycodeLUT} =
    useKeycodeChooserData();

  return (
    <PickerModal
      ariaLabel={t('Choose keycode')}
      heading={
        <>
          {t('Choose keycode')} —{' '}
          {t(target.field === 'keyUp' ? 'Up key' : 'Down key')}
        </>
      }
      onClose={onClose}
    >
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
    </PickerModal>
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

  return (
    <PickerModal
      ariaLabel={t('Choose icon')}
      heading={t('Choose icon')}
      variant="icon"
      onClose={onClose}
    >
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
              <IconGlyph aria-hidden="true">
                <FontAwesomeIcon icon={knobIconFa(icon.codepoint)} />
              </IconGlyph>
              <span>{icon.label}</span>
            </IconChoice>
          ))}
        </IconPickerGrid>
      </IconPickerBody>
    </PickerModal>
  );
}
