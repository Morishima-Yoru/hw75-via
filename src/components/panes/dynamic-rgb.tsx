import {useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import type {
  DynamicDriver,
  RgbCommand,
  RgbIndicator,
  RgbState,
} from 'src/utils/zmkx';
import {
  Checkbox,
  ErrorMessage,
  Field,
  FieldBody,
  Panel,
  Range,
  Segmented,
  SmallButton,
  StatusMessage,
} from './dynamic-ui';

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

const EFFECTS = [
  {value: 0, label: 'Solid'},
  {value: 1, label: 'Breathe'},
  {value: 2, label: 'Spectrum'},
  {value: 3, label: 'Swirl'},
] as const;

type Props = {
  driver: DynamicDriver;
  signal: AbortSignal;
};

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.name === 'Error'
    ? error.message
    : fallback;
}

export function DynamicRgbTab({driver, signal}: Props) {
  const {t} = useTranslation();
  const [state, setState] = useState<RgbState>();
  const [indicator, setIndicator] = useState<RgbIndicator>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const alive = useRef(true);
  const updateVersion = useRef(0);
  const pendingState = useRef<RgbState>();
  const stateTimer = useRef<number>();
  const indicatorVersion = useRef(0);
  const pendingIndicator = useRef<RgbIndicator>({});
  const indicatorTimer = useRef<number>();

  const fullControl = driver.supports('rgbFullControl');
  const hasIndicator = driver.supports('rgbIndicator');

  function flushState() {
    if (stateTimer.current !== undefined) {
      window.clearTimeout(stateTimer.current);
      stateTimer.current = undefined;
    }
    const next = pendingState.current;
    pendingState.current = undefined;
    if (!next || signal.aborted) return;
    const version = updateVersion.current;
    driver.rgb.setState(next).then(
      (updated) => {
        if (
          alive.current &&
          !signal.aborted &&
          version === updateVersion.current
        ) {
          setState(updated);
        }
      },
      (err) => {
        if (alive.current && !signal.aborted) {
          setError(errorMessage(err, 'Cannot update RGB lighting.'));
        }
      },
    );
  }

  function queueState(next: RgbState, immediate = false) {
    updateVersion.current++;
    setState(next);
    pendingState.current = next;
    if (immediate) {
      flushState();
    } else if (stateTimer.current === undefined) {
      stateTimer.current = window.setTimeout(flushState, 100);
    }
  }

  function flushIndicator() {
    if (indicatorTimer.current !== undefined) {
      window.clearTimeout(indicatorTimer.current);
      indicatorTimer.current = undefined;
    }
    const patch = pendingIndicator.current;
    pendingIndicator.current = {};
    if (!Object.keys(patch).length || signal.aborted) return;
    const version = indicatorVersion.current;
    driver.rgb.setIndicator(patch).then(
      (updated) => {
        if (
          alive.current &&
          !signal.aborted &&
          version === indicatorVersion.current
        ) {
          setIndicator(updated);
        }
      },
      (err) => {
        if (alive.current && !signal.aborted) {
          setError(errorMessage(err, 'Cannot update RGB indicator.'));
        }
      },
    );
  }

  function queueIndicator(patch: RgbIndicator, immediate = false) {
    indicatorVersion.current++;
    setIndicator((previous) => ({...previous, ...patch}));
    pendingIndicator.current = {...pendingIndicator.current, ...patch};
    if (immediate) {
      flushIndicator();
    } else if (indicatorTimer.current === undefined) {
      indicatorTimer.current = window.setTimeout(flushIndicator, 100);
    }
  }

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
      if (stateTimer.current !== undefined) {
        window.clearTimeout(stateTimer.current);
        stateTimer.current = undefined;
      }
      if (indicatorTimer.current !== undefined) {
        window.clearTimeout(indicatorTimer.current);
        indicatorTimer.current = undefined;
      }
      pendingState.current = undefined;
      pendingIndicator.current = {};
    };
  }, [driver, hasIndicator, signal]);

  async function control(command: RgbCommand) {
    setError('');
    try {
      const updated = await driver.rgb.control(command);
      if (alive.current && !signal.aborted) {
        updateVersion.current++;
        pendingState.current = undefined;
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

  function updateColor(patch: Partial<typeof color>) {
    if (!state) return;
    queueState({...state, color: {...color, ...patch}});
  }

  return (
    <div style={{display: 'grid', gap: '20px'}}>
      <Panel>
        <h2>{t('Underglow')}</h2>
        <Field>
          <span>{t('Toggle')}</span>
          <FieldBody>
            <Checkbox
              checked={rgbOn}
              disabled={!state}
              onChange={(e) =>
                control(e.currentTarget.checked ? RGB_ON : RGB_OFF)
              }
            />
            <span>{rgbOn ? t('On') : t('Off')}</span>
          </FieldBody>
        </Field>
        {fullControl ? (
          <>
            <Field>
              <span>{t('Hue')}</span>
              <FieldBody>
                <Range
                  min={0}
                  max={359}
                  value={color.h}
                  disabled={!rgbOn || !hueAdjustable}
                  onChange={(e) =>
                    updateColor({h: e.currentTarget.valueAsNumber})
                  }
                />
                <output>{color.h}°</output>
              </FieldBody>
            </Field>
            <Field>
              <span>{t('Saturation')}</span>
              <FieldBody>
                <Range
                  min={0}
                  max={100}
                  value={color.s}
                  disabled={!rgbOn}
                  onChange={(e) =>
                    updateColor({s: e.currentTarget.valueAsNumber})
                  }
                />
                <output>{color.s}%</output>
              </FieldBody>
            </Field>
            <Field>
              <span>{t('Brightness')}</span>
              <FieldBody>
                <Range
                  min={0}
                  max={100}
                  value={color.b}
                  disabled={!rgbOn || !brightnessAdjustable}
                  onChange={(e) =>
                    updateColor({b: e.currentTarget.valueAsNumber})
                  }
                />
                <output>{color.b}%</output>
              </FieldBody>
            </Field>
            <Field>
              <span>{t('Effect')}</span>
              <FieldBody>
                <Segmented>
                  {EFFECTS.map((item) => (
                    <SmallButton
                      key={item.value}
                      type="button"
                      $active={effect === item.value}
                      disabled={!rgbOn}
                      onClick={() =>
                        state && queueState({...state, effect: item.value})
                      }
                    >
                      {t(item.label)}
                    </SmallButton>
                  ))}
                </Segmented>
              </FieldBody>
            </Field>
          </>
        ) : (
          <>
            <Field>
              <span>{t('Hue')}</span>
              <FieldBody>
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
              </FieldBody>
            </Field>
            <Field>
              <span>{t('Saturation')}</span>
              <FieldBody>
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
              </FieldBody>
            </Field>
            <Field>
              <span>{t('Brightness')}</span>
              <FieldBody>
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
              </FieldBody>
            </Field>
            <Field>
              <span>{t('Effect')}</span>
              <FieldBody>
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
              </FieldBody>
            </Field>
          </>
        )}
        <Field>
          <span>{t('Speed')}</span>
          <FieldBody>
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
          </FieldBody>
        </Field>
        {error && <ErrorMessage role="alert">{t(error)}</ErrorMessage>}
      </Panel>
      {hasIndicator && (
        <Panel>
          <h2>{t('Indicator')}</h2>
          <Field>
            <span>{t('Enable')}</span>
            <FieldBody>
              <Checkbox
                checked={!!indicator?.enable}
                disabled={!indicator}
                onChange={(e) =>
                  queueIndicator({enable: e.currentTarget.checked}, true)
                }
              />
              <span>{indicator?.enable ? t('On') : t('Off')}</span>
            </FieldBody>
          </Field>
          {indicator?.enable && (
            <>
              <Field>
                <span>{t('Hue')}</span>
                <FieldBody>
                  <Range
                    min={0}
                    max={359}
                    value={indicator.hue ?? 120}
                    onChange={(e) =>
                      queueIndicator({hue: e.currentTarget.valueAsNumber})
                    }
                  />
                  <output>{indicator.hue ?? 120}°</output>
                </FieldBody>
              </Field>
              <Field>
                <span>{t('Saturation')}</span>
                <FieldBody>
                  <Range
                    min={0}
                    max={100}
                    value={indicator.saturation ?? 100}
                    onChange={(e) =>
                      queueIndicator({
                        saturation: e.currentTarget.valueAsNumber,
                      })
                    }
                  />
                  <output>{indicator.saturation ?? 100}%</output>
                </FieldBody>
              </Field>
              <Field>
                <span>{t('Active brightness')}</span>
                <FieldBody>
                  <Range
                    min={0}
                    max={255}
                    value={indicator.brightnessActive ?? 0}
                    onChange={(e) =>
                      queueIndicator({
                        brightnessActive: e.currentTarget.valueAsNumber,
                      })
                    }
                  />
                  <output>{indicator.brightnessActive ?? 0}</output>
                </FieldBody>
              </Field>
              <Field>
                <span>{t('Inactive brightness')}</span>
                <FieldBody>
                  <Range
                    min={0}
                    max={255}
                    value={indicator.brightnessInactive ?? 0}
                    onChange={(e) =>
                      queueIndicator({
                        brightnessInactive: e.currentTarget.valueAsNumber,
                      })
                    }
                  />
                  <output>{indicator.brightnessInactive ?? 0}</output>
                </FieldBody>
              </Field>
            </>
          )}
        </Panel>
      )}
    </div>
  );
}
