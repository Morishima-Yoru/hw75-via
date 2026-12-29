import {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import {checkKnobLayerName} from 'src/utils/knob-keycode-format';
import {
  DEFAULT_KNOB_ICON,
  knobIconGlyph,
  knobIconLabel,
} from 'src/utils/knob-icons';
import type {KnobMode, KnobPref, KnobPrefUpdate} from 'src/utils/zmkx';
import {KNOB_LIMITS} from 'src/utils/zmkx-protocol';
import {IconPickerModal} from './dynamic-knob-picker';
import {SplitDragHandle, type SplitListDragProps} from './dynamic-split-list';
import {
  Checkbox,
  Field,
  FieldBody,
  Range,
  Segmented,
  SmallButton,
} from './dynamic-ui';

const MODE_DISABLE = 0;
const MODE_SPRING = 3;
const MODE_SWITCH = 7;

const KNOB_MODE_OPTIONS: readonly {value: KnobMode; label: string}[] = [
  {value: MODE_DISABLE, label: 'Disable'},
  {value: 1, label: 'Inertia'},
  {value: 2, label: 'Encoder'},
  {value: MODE_SPRING, label: 'Spring'},
  {value: MODE_SWITCH, label: 'Switch'},
];

export type KnobModeOption = (typeof KNOB_MODE_OPTIONS)[number];

export function knobModeOptions(
  supportsSpring: boolean,
  supportsSwitch: boolean,
): KnobModeOption[] {
  return KNOB_MODE_OPTIONS.filter(
    (mode) =>
      (mode.value !== MODE_SPRING || supportsSpring) &&
      (mode.value !== MODE_SWITCH || supportsSwitch),
  );
}

const FunctionMain = styled.div`
  display: flex;
  gap: 8px;
  align-items: center;
  min-width: 0;
`;

const FunctionButtonContent = styled.span`
  display: inline-flex;
  gap: 6px;
  align-items: center;
`;

const IconGlyph = styled.span<{$size?: number}>`
  display: inline-block;
  font-family: 'HW75 Icons';
  font-size: ${({$size}) => $size ?? 18}px;
  line-height: 1;
  font-style: normal;
  font-weight: normal;
`;

const FunctionRow = styled.div<{
  $selected: boolean;
  $disabled: boolean;
  $draggable?: boolean;
  $dragging?: boolean;
  $dropEdge?: 'before' | 'after';
}>`
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  padding: 8px 10px;
  border: 1px solid
    ${({$selected}) =>
      $selected ? 'var(--color_accent)' : 'var(--border_color_cell)'};
  border-radius: 6px;
  background: ${({$selected}) =>
    $selected ? 'var(--bg_outside-accent)' : 'transparent'};
  opacity: ${({$disabled, $dragging}) =>
    $dragging ? 0.45 : $disabled ? 0.72 : 1};
  cursor: ${({$draggable}) => ($draggable ? 'grab' : 'default')};
  box-shadow: ${({$dropEdge}) =>
    $dropEdge === 'before'
      ? 'inset 0 2px 0 var(--color_accent)'
      : $dropEdge === 'after'
        ? 'inset 0 -2px 0 var(--color_accent)'
        : 'none'};
`;

const NameInput = styled.input`
  min-width: 160px;
  height: 34px;
  box-sizing: border-box;
  padding: 0 10px;
  border: 1px solid var(--border_color_cell);
  border-radius: 5px;
  background: var(--bg_outside-accent);
  color: var(--color_label-highlighted);
  font-family: inherit;
  font-size: 14px;

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }
  &:focus {
    outline: 2px solid var(--color_accent);
    outline-offset: 1px;
  }
`;

const NameError = styled.span`
  color: var(--color_error, #d15e5e);
  font-size: 13px;
`;

type KnobFunctionRowProps = {
  pref: KnobPref;
  name: string;
  selected: boolean;
  draggable: boolean;
  disabled?: boolean;
  dragging: boolean;
  dropEdge?: 'before' | 'after';
  dragProps: SplitListDragProps;
  showDragHandle: boolean;
  onSelect: () => void;
};

export function KnobFunctionRow({
  pref,
  name,
  selected,
  draggable,
  disabled = false,
  dragging,
  dropEdge,
  dragProps,
  showDragHandle,
  onSelect,
}: KnobFunctionRowProps) {
  const {t} = useTranslation();

  return (
    <FunctionRow
      {...dragProps}
      $draggable={draggable}
      $selected={selected}
      $disabled={disabled}
      $dragging={dragging}
      $dropEdge={dropEdge}
    >
      <FunctionMain>
        {showDragHandle && (
          <SplitDragHandle title={t('Drag to reorder')}>⋮⋮</SplitDragHandle>
        )}
        <SmallButton
          type="button"
          $active={selected}
          aria-pressed={selected}
          onClick={onSelect}
        >
          <FunctionButtonContent>
            <IconGlyph aria-hidden="true">{knobIconGlyph(pref.icon)}</IconGlyph>
            <span>{name}</span>
          </FunctionButtonContent>
        </SmallButton>
      </FunctionMain>
    </FunctionRow>
  );
}

type KnobPrefsEditorProps = {
  pref: KnobPref;
  modes: readonly KnobModeOption[];
  disabled?: boolean;
  formatKeycode: (code?: number) => string;
  onPickKey: (field: 'keyUp' | 'keyDown') => void;
  onQueue: (patch: KnobPrefUpdate, immediate?: boolean) => void;
};

export function KnobPrefsEditor({
  pref,
  modes,
  disabled = false,
  formatKeycode,
  onPickKey,
  onQueue,
}: KnobPrefsEditorProps) {
  const {t} = useTranslation();
  const [draftName, setDraftName] = useState(pref.layerName ?? '');
  const [nameError, setNameError] = useState('');
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const mode = pref.mode ?? MODE_DISABLE;
  const showSteps = mode !== MODE_SPRING && mode !== MODE_SWITCH;
  const showTorque = mode !== MODE_DISABLE;
  const iconGlyph = knobIconGlyph(pref.icon);
  const iconLabel = knobIconLabel(pref.icon ?? DEFAULT_KNOB_ICON) ?? t('Icon');
  const nameBytes = checkKnobLayerName(draftName).bytes;

  useEffect(() => {
    setDraftName(pref.layerName ?? '');
    setNameError('');
  }, [pref.layerId, pref.layerName]);

  function changeName(value: string) {
    setDraftName(value);
    const check = checkKnobLayerName(value);
    setNameError(
      check.error === 'too-long'
        ? t('Name is too long ({{bytes}}/{{max}} UTF-8 bytes).', {
            bytes: check.bytes,
            max: KNOB_LIMITS.layerNameMaxBytes,
          })
        : '',
    );
  }

  function commitName() {
    const check = checkKnobLayerName(draftName);
    if (check.error === 'empty') {
      setNameError(t('Name cannot be empty.'));
      return;
    }
    if (check.error === 'too-long') {
      setNameError(
        t('Name is too long ({{bytes}}/{{max}} UTF-8 bytes).', {
          bytes: check.bytes,
          max: KNOB_LIMITS.layerNameMaxBytes,
        }),
      );
      return;
    }
    setNameError('');
    setDraftName(check.name);
    if (check.name !== (pref.layerName ?? '')) {
      onQueue(
        {layerId: pref.layerId, active: true, layerName: check.name},
        true,
      );
    }
  }

  return (
    <>
      <Field>
        <span>{t('Name')}</span>
        <FieldBody>
          <IconGlyph $size={20} aria-hidden="true">
            {iconGlyph}
          </IconGlyph>
          <NameInput
            type="text"
            value={draftName}
            disabled={disabled}
            aria-invalid={Boolean(nameError)}
            onChange={(e) => changeName(e.currentTarget.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setDraftName(pref.layerName ?? '');
                setNameError('');
              }
            }}
          />
          <span>
            {nameBytes}/{KNOB_LIMITS.layerNameMaxBytes}
          </span>
          {nameError && <NameError role="alert">{nameError}</NameError>}
        </FieldBody>
      </Field>
      <Field>
        <span>{t('Icon')}</span>
        <FieldBody>
          <SmallButton
            type="button"
            disabled={disabled}
            onClick={() => setIconPickerOpen(true)}
          >
            <FunctionButtonContent>
              <IconGlyph aria-hidden="true">{iconGlyph}</IconGlyph>
              <span>{iconLabel}</span>
            </FunctionButtonContent>
          </SmallButton>
        </FieldBody>
      </Field>
      <Field>
        <span>{t('Customize')}</span>
        <FieldBody>
          <Checkbox
            checked={pref.active}
            disabled={disabled}
            onChange={(e) =>
              onQueue({
                layerId: pref.layerId,
                active: e.currentTarget.checked,
              })
            }
          />
          <span>{pref.active ? t('On') : t('Off')}</span>
        </FieldBody>
      </Field>
      <Field>
        <span>{t('Mode')}</span>
        <FieldBody>
          <Segmented>
            {modes.map((item) => (
              <SmallButton
                key={item.value}
                type="button"
                $active={mode === item.value}
                disabled={disabled || !pref.active}
                onClick={() =>
                  onQueue({
                    layerId: pref.layerId,
                    active: true,
                    mode: item.value,
                  })
                }
              >
                {t(item.label)}
              </SmallButton>
            ))}
          </Segmented>
        </FieldBody>
      </Field>
      <Field>
        <span>{t('Keybind')}</span>
        <FieldBody>
          <SmallButton
            type="button"
            disabled={disabled}
            onClick={() => onPickKey('keyUp')}
          >
            {t('Up key')}: {formatKeycode(pref.keyUp)}
          </SmallButton>
          <SmallButton
            type="button"
            disabled={disabled}
            onClick={() => onPickKey('keyDown')}
          >
            {t('Down key')}: {formatKeycode(pref.keyDown)}
          </SmallButton>
        </FieldBody>
      </Field>
      {showSteps && (
        <Field>
          <span>{t('Steps')}</span>
          <FieldBody>
            <Range
              min={KNOB_LIMITS.ppr.min}
              max={KNOB_LIMITS.ppr.max}
              value={pref.ppr ?? 24}
              disabled={disabled || !pref.active}
              onChange={(e) =>
                onQueue({
                  layerId: pref.layerId,
                  active: true,
                  ppr: e.currentTarget.valueAsNumber,
                })
              }
            />
            <output>{pref.ppr ?? 24}</output>
          </FieldBody>
        </Field>
      )}
      {showTorque && (
        <Field>
          <span>{t('Torque')}</span>
          <FieldBody>
            <Range
              min={KNOB_LIMITS.torqueLimit.min}
              max={KNOB_LIMITS.torqueLimit.max}
              step={0.1}
              value={pref.torqueLimit ?? 0}
              disabled={disabled || !pref.active}
              onChange={(e) =>
                onQueue({
                  layerId: pref.layerId,
                  active: true,
                  torqueLimit: e.currentTarget.valueAsNumber,
                })
              }
            />
            <output>{(pref.torqueLimit ?? 0).toFixed(1)}</output>
          </FieldBody>
        </Field>
      )}
      {iconPickerOpen && (
        <IconPickerModal
          selectedIcon={pref.icon}
          onClose={() => setIconPickerOpen(false)}
          onSelect={(codepoint) => {
            onQueue(
              {layerId: pref.layerId, active: true, icon: codepoint},
              true,
            );
            setIconPickerOpen(false);
          }}
        />
      )}
    </>
  );
}
