import {useRef, useSyncExternalStore} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import {dynamicCapabilities} from 'src/utils/dynamic-capabilities';
import {
  useRgbData,
  type DynamicResourceHost,
} from 'src/utils/dynamic-resource-host';
import {resourceView} from 'src/utils/resource-view';
import {
  createRgbSpeedControl,
  type RgbSpeedControl,
} from 'src/utils/rgb-control';
import {
  clampRgbSpeed,
  DEFAULT_RGB_COLOR,
  fromPickerColor,
  RGB_COMMAND_IDS,
  RGB_SPEED_LIMITS,
  rgbEditGates,
  rgbFallbackControls,
  rgbEffectOptions,
  rgbIndicatorView,
  toPickerColor,
  type RgbFallbackRowId,
} from 'src/utils/rgb-domain';
import type {DynamicDriver, RgbColor} from 'src/utils/zmkx';
import {RGB_INDICATOR_LIMITS} from 'src/utils/zmkx-protocol';
import {AccentRange} from '../inputs/accent-range';
import {AccentSlider} from '../inputs/accent-slider';
import {ColorPicker} from '../inputs/color-picker';
import {
  DynamicResourcePhase,
  Field,
  GroupHeading,
  NumericSelect,
} from './dynamic-fields-ui';
import {ErrorMessage, SmallButton} from './dynamic-ui';

type Props = {
  driver: DynamicDriver;
  host: DynamicResourceHost;
};

const PickerDisabled = styled.div<{$disabled: boolean}>`
  opacity: ${({$disabled}) => ($disabled ? 0.45 : 1)};
  pointer-events: ${({$disabled}) => ($disabled ? 'none' : 'auto')};
`;

type FallbackRowText = {
  readonly label: string;
  readonly decrease: string;
  readonly increase: string;
  readonly decreaseGlyph: string;
  readonly increaseGlyph: string;
};

const FALLBACK_ROW_TEXT: Record<RgbFallbackRowId, FallbackRowText> = {
  hue: {
    label: 'Hue',
    decrease: 'Decrease hue',
    increase: 'Increase hue',
    decreaseGlyph: '−',
    increaseGlyph: '+',
  },
  saturation: {
    label: 'Saturation',
    decrease: 'Decrease saturation',
    increase: 'Increase saturation',
    decreaseGlyph: '−',
    increaseGlyph: '+',
  },
  brightness: {
    label: 'Brightness',
    decrease: 'Decrease brightness',
    increase: 'Increase brightness',
    decreaseGlyph: '−',
    increaseGlyph: '+',
  },
  effect: {
    label: 'Effect',
    decrease: 'Previous effect',
    increase: 'Next effect',
    decreaseGlyph: '‹',
    increaseGlyph: '›',
  },
};

export function DynamicRgbFields({driver, host}: Props) {
  const {t} = useTranslation();
  const caps = dynamicCapabilities(driver);
  const fullControl = caps.rgbFullControl;
  const hasIndicator = caps.rgbIndicator;
  const {resource, applyState, applyIndicator, control} = useRgbData(host);
  const view = resourceView(resource);
  const speedControlRef = useRef<{
    identity: DynamicDriver['device'];
    control: typeof control;
    store: RgbSpeedControl;
  } | null>(null);
  if (
    !speedControlRef.current ||
    speedControlRef.current.identity !== driver.device ||
    speedControlRef.current.control !== control
  ) {
    speedControlRef.current = {
      identity: driver.device,
      control,
      store: createRgbSpeedControl({identity: driver.device, control}),
    };
  }
  const speedControl = speedControlRef.current.store;
  const legacySpeed = useSyncExternalStore(
    speedControl.subscribe,
    speedControl.getSnapshot,
  );
  const legacySetSpeed = speedControl.set;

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
  const gates = rgbEditGates(state, indicator);
  const speed = caps.rgbSpeed
    ? (state?.speed ?? RGB_SPEED_LIMITS.default)
    : legacySpeed;
  const setSpeed = caps.rgbSpeed
    ? (next: number) => {
        if (!state) return;
        const target = clampRgbSpeed(next);
        if (state.speed === target) return;
        applyState({speed: target});
      }
    : legacySetSpeed;
  const color = state?.color ?? DEFAULT_RGB_COLOR;
  const effect = state?.effect;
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

  return (
    <>
      <GroupHeading>{t('Underglow')}</GroupHeading>
      <Field label={t('Enable')}>
        <AccentSlider
          isChecked={gates.enabled}
          disabled={!gates.stateReady}
          onChange={(on) =>
            void control(on ? RGB_COMMAND_IDS.on : RGB_COMMAND_IDS.off)
          }
        />
      </Field>
      {fullControl ? (
        <>
          <Field label={t('Effect')}>
            <NumericSelect
              disabled={!gates.effectEnabled}
              options={effectOptions}
              value={effect}
              onChange={(effect) => applyState({effect})}
            />
          </Field>
          <Field label={t('Color')}>
            <PickerDisabled $disabled={!gates.hueAdjustable}>
              <ColorPicker
                color={toPickerColor(color.h, color.s)}
                setColor={(hue, sat) => {
                  if (!gates.hueAdjustable) return;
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
              disabled={!gates.brightnessAdjustable}
              onChange={(b) => updateColor({b})}
            />
          </Field>
        </>
      ) : (
        rgbFallbackControls(gates).map((row) => {
          const text = FALLBACK_ROW_TEXT[row.id];
          return (
            <Field key={row.id} label={t(text.label)}>
              <SmallButton
                type="button"
                disabled={!row.enabled}
                onClick={() => void control(row.decrease)}
                aria-label={t(text.decrease)}
              >
                {text.decreaseGlyph}
              </SmallButton>
              <SmallButton
                type="button"
                disabled={!row.enabled}
                onClick={() => void control(row.increase)}
                aria-label={t(text.increase)}
              >
                {text.increaseGlyph}
              </SmallButton>
            </Field>
          );
        })
      )}
      <Field label={t('Speed')}>
        <AccentRange
          min={RGB_SPEED_LIMITS.min}
          max={RGB_SPEED_LIMITS.max}
          step={1}
          value={speed}
          disabled={!gates.speed}
          onChange={setSpeed}
        />
      </Field>
      {hasIndicator && (
        <>
          <GroupHeading>{t('Indicator')}</GroupHeading>
          <Field label={t('Enable')}>
            <AccentSlider
              isChecked={indicatorOn}
              disabled={!gates.indicatorReady}
              onChange={(enable) => applyIndicator({enable}, true)}
            />
          </Field>
          {hasIndicatorEffect && (
            <Field label={t('Effect')}>
              <NumericSelect
                disabled={!gates.indicatorEffect}
                options={effectOptions}
                value={indicatorView.effect}
                onChange={(effect) => applyIndicator({effect})}
              />
            </Field>
          )}
          <Field label={t('Color')}>
            <PickerDisabled $disabled={!gates.indicatorColor}>
              <ColorPicker
                color={toPickerColor(
                  indicatorView.hue,
                  indicatorView.saturation,
                )}
                setColor={(hue, sat) => {
                  if (!gates.indicatorColor) return;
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
              disabled={!gates.indicatorBrightness}
              onChange={(brightness) => {
                if (gates.indicatorBrightness) applyIndicator({brightness});
              }}
            />
          </Field>
        </>
      )}
      {view.error && <ErrorMessage role="alert">{t(view.error)}</ErrorMessage>}
    </>
  );
}
