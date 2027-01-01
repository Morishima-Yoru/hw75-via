import {useTranslation} from 'react-i18next';
import {useDynamicOperation} from 'src/utils/dynamic-resource';
import {
  useRgbData,
  type DynamicResourceHost,
} from 'src/utils/dynamic-resource-host';
import {
  applyRgbStatePatch,
  DEFAULT_RGB_COLOR,
  fromPickerColor,
  RGB_COMMAND_IDS,
  rgbEffectCapabilities,
  rgbEffectOptions,
  rgbIndicatorView,
  toPickerColor,
} from 'src/utils/rgb-domain';
import type {
  DynamicDriver,
  RgbColor,
  RgbCommand,
  RgbEffect,
} from 'src/utils/zmkx';
import {RGB_INDICATOR_LIMITS} from 'src/utils/zmkx-protocol';
import {AccentRange} from '../inputs/accent-range';
import {AccentSelect} from '../inputs/accent-select';
import {AccentSlider} from '../inputs/accent-slider';
import {ColorPicker} from '../inputs/color-picker';
import {ControlRow, Detail, Label} from './grid';
import {ErrorMessage, Panel, SmallButton, StatusMessage} from './dynamic-ui';

type Props = {
  driver: DynamicDriver;
  host: DynamicResourceHost;
};

export function DynamicRgbTab({driver, host}: Props) {
  const {t} = useTranslation();
  const fullControl = driver.supports('rgbFullControl');
  const hasIndicator = driver.supports('rgbIndicator');
  const {resource, stateWrites, indicatorWrites} = useRgbData(host);
  const controlOperation = useDynamicOperation(resource, {
    errorMessage: 'Cannot control RGB lighting.',
  });
  const {value, loading, error} = resource;
  const state = value?.state;
  const indicator = value?.indicator;

  async function control(command: RgbCommand) {
    await controlOperation.run(() => driver.rgb.control(command), {
      apply: (current, updated) => {
        stateWrites.invalidate();
        return {...(current ?? {}), state: updated};
      },
    });
  }

  if (loading && !state) {
    return (
      <Panel>
        <StatusMessage role="status">
          {t('Loading RGB settings…')}
        </StatusMessage>
      </Panel>
    );
  }

  const rgbOn = !!state?.on;
  const color = state?.color ?? DEFAULT_RGB_COLOR;
  const effect = state?.effect;
  const {hueAdjustable, brightnessAdjustable} = rgbEffectCapabilities(effect);
  const hasIndicatorEffect = driver.supports('rgbIndicatorEffect');
  const indicatorView = rgbIndicatorView(indicator);
  const indicatorOn = indicatorView.on;
  const effectOptions = rgbEffectOptions().map((item) => ({
    value: item.value,
    label: t(item.label),
  }));

  function updateColor(patch: Partial<RgbColor>) {
    const latest = resource.value?.state;
    if (!latest) return;
    stateWrites.queue(applyRgbStatePatch(latest, {color: patch}));
  }

  return (
    <div style={{display: 'grid', gap: '20px'}}>
      <Panel>
        <h2>{t('Underglow')}</h2>
        <ControlRow>
          <Label>{t('Toggle')}</Label>
          <Detail>
            <AccentSlider
              isChecked={rgbOn}
              disabled={!state}
              onChange={(on) =>
                control(on ? RGB_COMMAND_IDS.on : RGB_COMMAND_IDS.off)
              }
            />
          </Detail>
        </ControlRow>
        {fullControl ? (
          <>
            <ControlRow>
              <Label>{t('Color')}</Label>
              <Detail>
                <div
                  style={{
                    opacity: rgbOn && hueAdjustable ? 1 : 0.45,
                    pointerEvents: rgbOn && hueAdjustable ? 'auto' : 'none',
                  }}
                >
                  <ColorPicker
                    color={toPickerColor(color.h, color.s)}
                    setColor={(hue, sat) => {
                      if (!rgbOn || !hueAdjustable) return;
                      const next = fromPickerColor(hue, sat);
                      updateColor({h: next.hue, s: next.saturation});
                    }}
                  />
                </div>
              </Detail>
            </ControlRow>
            <ControlRow>
              <Label>{t('Brightness')}</Label>
              <Detail>
                <AccentRange
                  min={0}
                  max={100}
                  value={color.b}
                  disabled={!rgbOn || !brightnessAdjustable}
                  onChange={(b) => updateColor({b})}
                />
              </Detail>
            </ControlRow>
            <ControlRow>
              <Label>{t('Effect')}</Label>
              <Detail>
                <AccentSelect
                  isDisabled={!rgbOn}
                  options={effectOptions}
                  value={
                    effectOptions.find((item) => item.value === effect) ?? null
                  }
                  onChange={(option: any) => {
                    const latest = resource.value?.state;
                    if (option && latest && rgbOn) {
                      stateWrites.queue(
                        applyRgbStatePatch(latest, {
                          effect: Number(option.value) as RgbEffect,
                        }),
                      );
                    }
                  }}
                />
              </Detail>
            </ControlRow>
          </>
        ) : (
          <>
            <ControlRow>
              <Label>{t('Hue')}</Label>
              <Detail>
                <SmallButton
                  type="button"
                  disabled={!rgbOn}
                  onClick={() => control(RGB_COMMAND_IDS.hueDecrease)}
                  aria-label="Decrease hue"
                >
                  −
                </SmallButton>
                <SmallButton
                  type="button"
                  disabled={!rgbOn}
                  onClick={() => control(RGB_COMMAND_IDS.hueIncrease)}
                  aria-label="Increase hue"
                >
                  +
                </SmallButton>
              </Detail>
            </ControlRow>
            <ControlRow>
              <Label>{t('Saturation')}</Label>
              <Detail>
                <SmallButton
                  type="button"
                  disabled={!rgbOn}
                  onClick={() => control(RGB_COMMAND_IDS.saturationDecrease)}
                  aria-label="Decrease saturation"
                >
                  −
                </SmallButton>
                <SmallButton
                  type="button"
                  disabled={!rgbOn}
                  onClick={() => control(RGB_COMMAND_IDS.saturationIncrease)}
                  aria-label="Increase saturation"
                >
                  +
                </SmallButton>
              </Detail>
            </ControlRow>
            <ControlRow>
              <Label>{t('Brightness')}</Label>
              <Detail>
                <SmallButton
                  type="button"
                  disabled={!rgbOn}
                  onClick={() => control(RGB_COMMAND_IDS.brightnessDecrease)}
                  aria-label="Decrease brightness"
                >
                  −
                </SmallButton>
                <SmallButton
                  type="button"
                  disabled={!rgbOn}
                  onClick={() => control(RGB_COMMAND_IDS.brightnessIncrease)}
                  aria-label="Increase brightness"
                >
                  +
                </SmallButton>
              </Detail>
            </ControlRow>
            <ControlRow>
              <Label>{t('Effect')}</Label>
              <Detail>
                <SmallButton
                  type="button"
                  disabled={!rgbOn}
                  onClick={() => control(RGB_COMMAND_IDS.effectPrevious)}
                  aria-label="Previous effect"
                >
                  ‹
                </SmallButton>
                <SmallButton
                  type="button"
                  disabled={!rgbOn}
                  onClick={() => control(RGB_COMMAND_IDS.effectNext)}
                  aria-label="Next effect"
                >
                  ›
                </SmallButton>
              </Detail>
            </ControlRow>
          </>
        )}
        <ControlRow>
          <Label>{t('Speed')}</Label>
          <Detail>
            <SmallButton
              type="button"
              disabled={!rgbOn}
              onClick={() => control(RGB_COMMAND_IDS.speedDecrease)}
              aria-label="Decrease speed"
            >
              −
            </SmallButton>
            <SmallButton
              type="button"
              disabled={!rgbOn}
              onClick={() => control(RGB_COMMAND_IDS.speedIncrease)}
              aria-label="Increase speed"
            >
              +
            </SmallButton>
          </Detail>
        </ControlRow>
        {error && <ErrorMessage role="alert">{t(error)}</ErrorMessage>}
      </Panel>
      {hasIndicator && (
        <Panel>
          <h2>{t('Indicator')}</h2>
          <ControlRow>
            <Label>{t('Enable')}</Label>
            <Detail>
              <AccentSlider
                isChecked={indicatorOn}
                disabled={!indicator}
                onChange={(enable) => indicatorWrites.queue({enable}, true)}
              />
            </Detail>
          </ControlRow>
          <ControlRow>
            <Label>{t('Brightness')}</Label>
            <Detail>
              <AccentRange
                min={RGB_INDICATOR_LIMITS.brightness.min}
                max={RGB_INDICATOR_LIMITS.brightness.max}
                value={indicatorView.brightness}
                disabled={!indicatorOn}
                onChange={(brightness) => {
                  if (indicatorOn) indicatorWrites.queue({brightness});
                }}
              />
            </Detail>
          </ControlRow>
          <ControlRow>
            <Label>{t('Color')}</Label>
            <Detail>
              <div
                style={{
                  opacity: indicatorOn ? 1 : 0.45,
                  pointerEvents: indicatorOn ? 'auto' : 'none',
                }}
              >
                <ColorPicker
                  color={toPickerColor(
                    indicatorView.hue,
                    indicatorView.saturation,
                  )}
                  setColor={(hue, sat) => {
                    if (!indicatorOn) return;
                    const next = fromPickerColor(hue, sat);
                    indicatorWrites.queue({
                      hue: next.hue,
                      saturation: next.saturation,
                    });
                  }}
                />
              </div>
            </Detail>
          </ControlRow>
          {hasIndicatorEffect && (
            <ControlRow>
              <Label>{t('Effect')}</Label>
              <Detail>
                <AccentSelect
                  isDisabled={!indicatorOn}
                  options={effectOptions}
                  value={
                    effectOptions.find(
                      (item) => item.value === indicatorView.effect,
                    ) ?? null
                  }
                  onChange={(option: any) => {
                    if (option && indicatorOn) {
                      indicatorWrites.queue({
                        effect: Number(option.value) as RgbEffect,
                      });
                    }
                  }}
                />
              </Detail>
            </ControlRow>
          )}
        </Panel>
      )}
    </div>
  );
}
