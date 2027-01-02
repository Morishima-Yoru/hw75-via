import {useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import {dynamicCapabilities} from 'src/utils/dynamic-capabilities';
import {
  useRgbData,
  type DynamicResourceHost,
} from 'src/utils/dynamic-resource-host';
import {resourceView} from 'src/utils/resource-view';
import {
  clampRgbSpeed,
  DEFAULT_RGB_COLOR,
  fromPickerColor,
  RGB_COMMAND_IDS,
  RGB_SPEED_LIMITS,
  rgbEffectCapabilities,
  rgbEffectOptions,
  rgbIndicatorView,
  rgbSpeedCommands,
  toPickerColor,
} from 'src/utils/rgb-domain';
import {loadRgbSpeed, saveRgbSpeed} from 'src/utils/rgb-speed-memory';
import type {DynamicDriver, RgbColor, RgbEffect} from 'src/utils/zmkx';
import {RGB_INDICATOR_LIMITS} from 'src/utils/zmkx-protocol';
import {AccentRange} from '../inputs/accent-range';
import {AccentSelect} from '../inputs/accent-select';
import {AccentSlider} from '../inputs/accent-slider';
import {ColorPicker} from '../inputs/color-picker';
import {DynamicResourcePhase, Field, GroupHeading} from './dynamic-fields-ui';
import {ErrorMessage, SmallButton} from './dynamic-ui';

type Props = {
  driver: DynamicDriver;
  host: DynamicResourceHost;
};

const PickerDisabled = styled.div<{$disabled: boolean}>`
  opacity: ${({$disabled}) => ($disabled ? 0.45 : 1)};
  pointer-events: ${({$disabled}) => ($disabled ? 'none' : 'auto')};
`;

type RgbEffectSelectProps = {
  disabled: boolean;
  options: readonly {value: RgbEffect; label: string}[];
  value: RgbEffect | undefined;
  onChange: (effect: RgbEffect) => void;
};

function RgbEffectSelect({
  disabled,
  options,
  value,
  onChange,
}: RgbEffectSelectProps) {
  return (
    <AccentSelect
      isDisabled={disabled}
      options={options}
      value={options.find((item) => item.value === value) ?? null}
      onChange={(option: any) => {
        if (option) onChange(Number(option.value) as RgbEffect);
      }}
    />
  );
}

export function DynamicRgbFields({driver, host}: Props) {
  const {t} = useTranslation();
  const caps = dynamicCapabilities(driver);
  const fullControl = caps.rgbFullControl;
  const hasIndicator = caps.rgbIndicator;
  const {resource, applyState, applyIndicator, control} = useRgbData(host);
  const view = resourceView(resource);
  const [speed, setSpeed] = useState(() => loadRgbSpeed(driver.device));
  const speedRef = useRef(speed);

  if (view.phase !== 'ready') {
    return (
      <DynamicResourcePhase
        heading="Underglow"
        loadingLabel="Loading RGB settings…"
        view={view}
      />
    );
  }

  const {state, indicator} = view.value;
  const rgbOn = !!state?.on;
  const color = state?.color ?? DEFAULT_RGB_COLOR;
  const effect = state?.effect;
  const {hueAdjustable, brightnessAdjustable} = rgbEffectCapabilities(effect);
  const hasIndicatorEffect = caps.rgbIndicatorEffect;
  const indicatorView = rgbIndicatorView(indicator);
  const indicatorOn = indicatorView.on;
  const effectOptions = rgbEffectOptions().map((item) => ({
    value: item.value,
    label: t(item.label),
  }));

  function updateColor(patch: Partial<RgbColor>) {
    if (!state) return;
    applyState({color: patch});
  }

  function updateSpeed(next: number) {
    const target = clampRgbSpeed(next);
    const previous = speedRef.current;
    if (target === previous) return;
    speedRef.current = target;
    setSpeed(target);
    saveRgbSpeed(driver.device, target);
    for (const command of rgbSpeedCommands(previous, target)) {
      void control(command);
    }
  }

  return (
    <>
      <GroupHeading>{t('Underglow')}</GroupHeading>
      <Field label={t('Enable')}>
        <AccentSlider
          isChecked={rgbOn}
          disabled={!state}
          onChange={(on) =>
            void control(on ? RGB_COMMAND_IDS.on : RGB_COMMAND_IDS.off)
          }
        />
      </Field>
      {fullControl ? (
        <>
          <Field label={t('Effect')}>
            <RgbEffectSelect
              disabled={!rgbOn}
              options={effectOptions}
              value={effect}
              onChange={(effect) => applyState({effect})}
            />
          </Field>
          <Field label={t('Color')}>
            <PickerDisabled $disabled={!rgbOn || !hueAdjustable}>
              <ColorPicker
                color={toPickerColor(color.h, color.s)}
                setColor={(hue, sat) => {
                  if (!rgbOn || !hueAdjustable) return;
                  const next = fromPickerColor(hue, sat);
                  updateColor({h: next.hue, s: next.saturation});
                }}
              />
            </PickerDisabled>
          </Field>
          <Field label={t('Brightness')}>
            <AccentRange
              min={0}
              max={100}
              step={1}
              value={color.b}
              disabled={!rgbOn || !brightnessAdjustable}
              onChange={(b) => updateColor({b})}
            />
          </Field>
        </>
      ) : (
        <>
          <Field label={t('Hue')}>
            <SmallButton
              type="button"
              disabled={!rgbOn || !hueAdjustable}
              onClick={() => void control(RGB_COMMAND_IDS.hueDecrease)}
              aria-label={t('Decrease hue')}
            >
              −
            </SmallButton>
            <SmallButton
              type="button"
              disabled={!rgbOn || !hueAdjustable}
              onClick={() => void control(RGB_COMMAND_IDS.hueIncrease)}
              aria-label={t('Increase hue')}
            >
              +
            </SmallButton>
          </Field>
          <Field label={t('Saturation')}>
            <SmallButton
              type="button"
              disabled={!rgbOn || !hueAdjustable}
              onClick={() => void control(RGB_COMMAND_IDS.saturationDecrease)}
              aria-label={t('Decrease saturation')}
            >
              −
            </SmallButton>
            <SmallButton
              type="button"
              disabled={!rgbOn || !hueAdjustable}
              onClick={() => void control(RGB_COMMAND_IDS.saturationIncrease)}
              aria-label={t('Increase saturation')}
            >
              +
            </SmallButton>
          </Field>
          <Field label={t('Brightness')}>
            <SmallButton
              type="button"
              disabled={!rgbOn || !brightnessAdjustable}
              onClick={() => void control(RGB_COMMAND_IDS.brightnessDecrease)}
              aria-label={t('Decrease brightness')}
            >
              −
            </SmallButton>
            <SmallButton
              type="button"
              disabled={!rgbOn || !brightnessAdjustable}
              onClick={() => void control(RGB_COMMAND_IDS.brightnessIncrease)}
              aria-label={t('Increase brightness')}
            >
              +
            </SmallButton>
          </Field>
          <Field label={t('Effect')}>
            <SmallButton
              type="button"
              disabled={!rgbOn}
              onClick={() => void control(RGB_COMMAND_IDS.effectPrevious)}
              aria-label={t('Previous effect')}
            >
              ‹
            </SmallButton>
            <SmallButton
              type="button"
              disabled={!rgbOn}
              onClick={() => void control(RGB_COMMAND_IDS.effectNext)}
              aria-label={t('Next effect')}
            >
              ›
            </SmallButton>
          </Field>
        </>
      )}
      <Field label={t('Speed')}>
        <AccentRange
          min={RGB_SPEED_LIMITS.min}
          max={RGB_SPEED_LIMITS.max}
          step={1}
          value={speed}
          disabled={!rgbOn}
          onChange={updateSpeed}
        />
      </Field>
      {hasIndicator && (
        <>
          <GroupHeading>{t('Indicator')}</GroupHeading>
          <Field label={t('Enable')}>
            <AccentSlider
              isChecked={indicatorOn}
              disabled={!indicator}
              onChange={(enable) => applyIndicator({enable}, true)}
            />
          </Field>
          {hasIndicatorEffect && (
            <Field label={t('Effect')}>
              <RgbEffectSelect
                disabled={!indicatorOn}
                options={effectOptions}
                value={indicatorView.effect}
                onChange={(effect) => applyIndicator({effect})}
              />
            </Field>
          )}
          <Field label={t('Color')}>
            <PickerDisabled $disabled={!indicatorOn}>
              <ColorPicker
                color={toPickerColor(
                  indicatorView.hue,
                  indicatorView.saturation,
                )}
                setColor={(hue, sat) => {
                  if (!indicatorOn) return;
                  const next = fromPickerColor(hue, sat);
                  applyIndicator({
                    hue: next.hue,
                    saturation: next.saturation,
                  });
                }}
              />
            </PickerDisabled>
          </Field>
          <Field label={t('Brightness')}>
            <AccentRange
              min={RGB_INDICATOR_LIMITS.brightness.min}
              max={RGB_INDICATOR_LIMITS.brightness.max}
              step={1}
              value={indicatorView.brightness}
              disabled={!indicatorOn}
              onChange={(brightness) => {
                if (indicatorOn) applyIndicator({brightness});
              }}
            />
          </Field>
        </>
      )}
      {view.error && <ErrorMessage role="alert">{t(view.error)}</ErrorMessage>}
    </>
  );
}
