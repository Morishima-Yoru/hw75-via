import {useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import type {
  DynamicDriver,
  RgbCommand,
  RgbEffect,
  RgbIndicator,
  RgbState,
} from 'src/utils/zmkx';
import {RGB_INDICATOR_LIMITS} from 'src/utils/zmkx-protocol';
import {useWriteQueue} from 'src/utils/write-queue';
import {AccentRange} from '../inputs/accent-range';
import {AccentSelect} from '../inputs/accent-select';
import {AccentSlider} from '../inputs/accent-slider';
import {ColorPicker} from '../inputs/color-picker';
import {ControlRow, Detail, Label} from './grid';
import {ErrorMessage, Panel, SmallButton, StatusMessage} from './dynamic-ui';

const RGB_ON = 1;
const RGB_OFF = 2;
const RGB_HUI = 3;
const RGB_HUD = 4;
const RGB_SAI = 5;
const RGB_SAD = 6;
const RGB_BRI = 7;
const RGB_BRD = 8;
const RGB_SPI = 9;
const RGB_SPD = 10;
const RGB_EFF = 11;
const RGB_EFR = 12;

const EFFECTS: readonly {value: RgbEffect; label: string}[] = [
  {value: 0, label: 'Solid'},
  {value: 1, label: 'Breathe'},
  {value: 2, label: 'Spectrum'},
  {value: 3, label: 'Swirl'},
];

type Props = {
  driver: DynamicDriver;
  signal: AbortSignal;
};

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.name === 'Error'
    ? error.message
    : fallback;
}

// ColorPicker uses VIA's 0..255 hue/saturation scale while the Dynamic
// indicator protocol uses hue 0..359 and saturation 0..100.
function toPickerColor(hue: number, saturation: number) {
  return {
    hue: Math.round((hue * 255) / RGB_INDICATOR_LIMITS.hue.max),
    sat: Math.round(
      (saturation * 255) / RGB_INDICATOR_LIMITS.saturation.max,
    ),
  };
}

function fromPickerColor(hue255: number, sat255: number) {
  return {
    hue: Math.round(
      (hue255 * RGB_INDICATOR_LIMITS.hue.max) / 255,
    ),
    saturation: Math.round(
      (sat255 * RGB_INDICATOR_LIMITS.saturation.max) / 255,
    ),
  };
}

export function DynamicRgbTab({driver, signal}: Props) {
  const {t} = useTranslation();
  const [state, setState] = useState<RgbState>();
  const [indicator, setIndicator] = useState<RgbIndicator>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const alive = useRef(true);

  const fullControl = driver.supports('rgbFullControl');
  const hasIndicator = driver.supports('rgbIndicator');

  const stateWrites = useWriteQueue<RgbState, RgbState>({
    send: (next) => driver.rgb.setState(next),
    merge: (_pending, next) => next,
    signal,
    onQueue: (next) => setState(next),
    onSuccess: (updated) => setState(updated),
    onError: (err) => {
      setError(errorMessage(err, 'Cannot update RGB lighting.'));
    },
  });

  const indicatorWrites = useWriteQueue<RgbIndicator, RgbIndicator>({
    send: (patch) => driver.rgb.setIndicator(patch),
    merge: (pending, next) => ({...(pending ?? {}), ...next}),
    isEmpty: (patch) => Object.keys(patch).length === 0,
    signal,
    onQueue: (patch) =>
      setIndicator((previous) => ({...previous, ...patch})),
    onSuccess: (updated) => setIndicator(updated),
    onError: (err) => {
      setError(errorMessage(err, 'Cannot update RGB indicator.'));
    },
  });

  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    setLoading(true);
    setError('');
    (async () => {
      try {
        const next = await driver.rgb.getState();
        if (!cancelled) setState(next);
        if (hasIndicator) {
          const nextIndicator = await driver.rgb.getIndicator();
          if (!cancelled) setIndicator(nextIndicator);
        }
      } catch (err) {
        if (!cancelled && !signal.aborted) {
          setError(errorMessage(err, 'Cannot read RGB lighting.'));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      alive.current = false;
      stateWrites.invalidate();
      indicatorWrites.invalidate();
    };
  }, [driver, hasIndicator, signal]);

  async function control(command: RgbCommand) {
    setError('');
    try {
      const updated = await driver.rgb.control(command);
      if (alive.current && !signal.aborted) {
        stateWrites.invalidate();
        setState(updated);
      }
    } catch (err) {
      if (alive.current && !signal.aborted) {
        setError(errorMessage(err, 'Cannot control RGB lighting.'));
      }
    }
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
  const color = state?.color ?? {h: 0, s: 0, b: 0};
  const effect = state?.effect ?? -1;
  const hueAdjustable = effect !== 2 && effect !== 3;
  const brightnessAdjustable = effect !== 1;
  const hasIndicatorEffect = driver.supports('rgbIndicatorEffect');
  const indicatorOn = !!indicator?.enable;
  const effectOptions = EFFECTS.map((item) => ({
    value: item.value,
    label: t(item.label),
  }));

  function updateColor(patch: Partial<typeof color>) {
    if (!state) return;
    stateWrites.queue({...state, color: {...color, ...patch}});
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
              onChange={(on) => control(on ? RGB_ON : RGB_OFF)}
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
                    if (option && state && rgbOn) {
                      stateWrites.queue({
                        ...state,
                        effect: Number(option.value) as RgbEffect,
                      });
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
                  onClick={() => control(RGB_HUD)}
                  aria-label="Decrease hue"
                >
                  −
                </SmallButton>
                <SmallButton
                  type="button"
                  disabled={!rgbOn}
                  onClick={() => control(RGB_HUI)}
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
                  onClick={() => control(RGB_SAD)}
                  aria-label="Decrease saturation"
                >
                  −
                </SmallButton>
                <SmallButton
                  type="button"
                  disabled={!rgbOn}
                  onClick={() => control(RGB_SAI)}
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
                  onClick={() => control(RGB_BRD)}
                  aria-label="Decrease brightness"
                >
                  −
                </SmallButton>
                <SmallButton
                  type="button"
                  disabled={!rgbOn}
                  onClick={() => control(RGB_BRI)}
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
                  onClick={() => control(RGB_EFR)}
                  aria-label="Previous effect"
                >
                  ‹
                </SmallButton>
                <SmallButton
                  type="button"
                  disabled={!rgbOn}
                  onClick={() => control(RGB_EFF)}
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
              onClick={() => control(RGB_SPD)}
              aria-label="Decrease speed"
            >
              −
            </SmallButton>
            <SmallButton
              type="button"
              disabled={!rgbOn}
              onClick={() => control(RGB_SPI)}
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
                value={
                  indicator?.brightness ??
                  RGB_INDICATOR_LIMITS.brightness.default
                }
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
                    indicator?.hue ?? RGB_INDICATOR_LIMITS.hue.default,
                    indicator?.saturation ??
                      RGB_INDICATOR_LIMITS.saturation.default,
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
                      (item) => item.value === (indicator?.effect ?? 0),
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
