import {FontAwesomeIcon} from '@fortawesome/react-fontawesome';
import {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import {
  knobModeUi,
  knobPrefActivePatch,
  knobPrefEditPatch,
  type KnobModeOption,
} from 'src/utils/knob-domain';
import {
  DEFAULT_KNOB_ICON,
  knobIconLabel,
} from 'src/utils/knob-icons';
import {knobIconFa} from 'src/utils/knob-icon-fa';
import {
  commitKnobLayerName,
  createKnobLayerNameDraft,
  editKnobLayerName,
  revertKnobLayerName,
  type KnobLayerNameDraft,
} from 'src/utils/knob-naming';
import type {KnobPref, KnobPrefUpdate} from 'src/utils/zmkx';
import {KNOB_LIMITS} from 'src/utils/zmkx-protocol';
import {AccentButton} from '../inputs/accent-button';
import {AccentRange} from '../inputs/accent-range';
import {AccentSlider} from '../inputs/accent-slider';
import {
  Field,
  Grip,
  ItemGlyph,
  ItemName,
  ItemRow,
  NameInput,
  NumericSelect,
} from './dynamic-fields-ui';
import {IconPickerModal} from './dynamic-knob-picker';
import type {SplitListDragProps} from './dynamic-split-list';
import {Notice} from './dynamic-ui';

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
    <ItemRow
      {...dragProps}
      draggable={draggable}
      $selected={selected}
      $muted={disabled}
      $dragging={dragging}
      $dropEdge={dropEdge}
      onClick={onSelect}
    >
      {showDragHandle && <Grip title={t('Drag to reorder')}>⋮⋮</Grip>}
      <ItemGlyph aria-hidden="true">
        <FontAwesomeIcon icon={knobIconFa(pref.icon)} />
      </ItemGlyph>
      <ItemName>{name}</ItemName>
    </ItemRow>
  );
}

type KnobPrefsEditorProps = {
  pref: KnobPref;
  modes: readonly KnobModeOption[];
  disabled?: boolean;
  preserveActive?: boolean;
  formatKeycode: (code?: number) => string;
  onPickKey: (field: 'keyUp' | 'keyDown') => void;
  onQueue: (patch: KnobPrefUpdate, immediate?: boolean) => void;
};

export function KnobPrefsEditor({
  pref,
  modes,
  disabled = false,
  preserveActive = false,
  formatKeycode,
  onPickKey,
  onQueue,
}: KnobPrefsEditorProps) {
  const {t} = useTranslation();
  const [nameState, setNameState] = useState<KnobLayerNameDraft>(() =>
    createKnobLayerNameDraft(pref),
  );
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const {mode, showSteps, showTorque} = knobModeUi(pref.mode);
  const iconFa = knobIconFa(pref.icon);
  const iconLabel = knobIconLabel(pref.icon ?? DEFAULT_KNOB_ICON) ?? t('Icon');
  const modeOptions = modes.map((item) => ({
    value: item.value,
    label: t(item.label),
  }));

  useEffect(() => {
    setNameState(createKnobLayerNameDraft(pref));
  }, [pref.layerId, pref.layerName]);

  function nameErrorText(error: KnobLayerNameDraft['error'], bytes: number) {
    if (error === 'empty') return t('Name cannot be empty.');
    if (error === 'too-long') {
      return t('Name is too long ({{bytes}}/{{max}} UTF-8 bytes).', {
        bytes,
        max: KNOB_LIMITS.layerNameMaxBytes,
      });
    }
    return '';
  }

  const nameError = nameErrorText(nameState.error, nameState.bytes);

  function changeName(value: string) {
    setNameState(editKnobLayerName(value));
  }

  function commitName() {
    const result = commitKnobLayerName(nameState, pref, preserveActive);
    setNameState(result.state);
    if (result.status === 'saved') onQueue(result.patch, result.immediate);
  }

  return (
    <>
      {!pref.active && !preserveActive && (
        <Notice role="status">
          {t('Editing this function turns Customize on.')}
        </Notice>
      )}
      <Field label={t('Name')}>
        <NameInput
          type="text"
          value={nameState.draft}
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
              setNameState(revertKnobLayerName(pref));
            }
          }}
        />
        {nameError && <NameError role="alert">{nameError}</NameError>}
      </Field>
      <Field label={t('Icon')}>
        <AccentButton
          type="button"
          disabled={disabled}
          aria-label={t('Choose icon')}
          title={iconLabel}
          onClick={() => setIconPickerOpen(true)}
        >
          <FontAwesomeIcon icon={iconFa} aria-hidden="true" />
        </AccentButton>
      </Field>
      <Field label={t('Customize')}>
        <AccentSlider
          isChecked={pref.active}
          disabled={disabled}
          onChange={(active) => onQueue(knobPrefActivePatch(pref, active))}
        />
      </Field>
      <Field label={t('Mode')}>
        <NumericSelect
          disabled={disabled}
          options={modeOptions}
          value={mode}
          onChange={(mode) =>
            onQueue(knobPrefEditPatch(pref, {mode}, preserveActive))
          }
        />
      </Field>
      <Field label={t('Key Up')}>
        <AccentButton
          type="button"
          disabled={disabled}
          onClick={() => onPickKey('keyUp')}
        >
          {formatKeycode(pref.keyUp)}
        </AccentButton>
      </Field>
      <Field label={t('Key Down')}>
        <AccentButton
          type="button"
          disabled={disabled}
          onClick={() => onPickKey('keyDown')}
        >
          {formatKeycode(pref.keyDown)}
        </AccentButton>
      </Field>
      {showSteps && (
        <Field label={t('Steps (PPR)')}>
          <AccentRange
            min={KNOB_LIMITS.ppr.min}
            max={KNOB_LIMITS.ppr.max}
            step={1}
            value={pref.ppr ?? KNOB_LIMITS.ppr.default}
            disabled={disabled}
            onChange={(ppr) =>
              onQueue(knobPrefEditPatch(pref, {ppr}, preserveActive))
            }
          />
        </Field>
      )}
      {showTorque && (
        <Field label={t('Torque Limit')}>
          <AccentRange
            min={KNOB_LIMITS.torqueLimit.min}
            max={KNOB_LIMITS.torqueLimit.max}
            step={KNOB_LIMITS.torqueLimit.step}
            value={pref.torqueLimit ?? KNOB_LIMITS.torqueLimit.default}
            disabled={disabled}
            onChange={(torqueLimit) =>
              onQueue(
                knobPrefEditPatch(pref, {torqueLimit}, preserveActive),
              )
            }
          />
        </Field>
      )}
      {iconPickerOpen && (
        <IconPickerModal
          selectedIcon={pref.icon}
          onClose={() => setIconPickerOpen(false)}
          onSelect={(codepoint) => {
            onQueue(
              knobPrefEditPatch(pref, {icon: codepoint}, preserveActive),
              true,
            );
            setIconPickerOpen(false);
          }}
        />
      )}
    </>
  );
}
