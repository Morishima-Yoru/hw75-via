import {useCallback, useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import type {
  DynamicDriver,
  KnobConfig,
  KnobMode,
  KnobPref,
  KnobPrefUpdate,
  MotorState,
} from 'src/utils/zmkx';
import {
  Chart,
  Checkbox,
  ControlRow,
  ErrorMessage,
  Field,
  FieldBody,
  Metric,
  MetricGrid,
  MetricLabel,
  MetricValue,
  Notice,
  Panel,
  Range,
  Segmented,
  SmallButton,
  StatusMessage,
  TabButton,
  Tabs,
} from './dynamic-ui';

const MODE_DISABLE = 0;
const MODE_INERTIA = 1;
const MODE_ENCODER = 2;
const MODE_SPRING = 3;
const MODE_DAMPED = 4;
const MODE_SPIN = 5;
const MODE_RATCHET = 6;
const MODE_SWITCH = 7;

const DEMO_MODES: readonly {value: KnobMode; label: string}[] = [
  {value: MODE_INERTIA, label: 'Inertia'},
  {value: MODE_ENCODER, label: 'Encoder'},
  {value: MODE_SPRING, label: 'Spring'},
  {value: MODE_DAMPED, label: 'Damped'},
  {value: MODE_SPIN, label: 'Spin'},
  {value: MODE_RATCHET, label: 'Ratchet'},
  {value: MODE_SWITCH, label: 'Switch'},
];

const PREF_MODES: readonly {value: KnobMode; label: string}[] = [
  {value: MODE_DISABLE, label: 'Disable'},
  {value: MODE_INERTIA, label: 'Inertia'},
  {value: MODE_ENCODER, label: 'Encoder'},
  {value: MODE_SPRING, label: 'Spring'},
  {value: MODE_SWITCH, label: 'Switch'},
];

const ChartLegend = styled.div`
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  font-size: 13px;
  opacity: 0.9;
`;

const FunctionList = styled.div`
  display: grid;
  gap: 8px;
  width: 100%;
`;

const FunctionRow = styled.div<{$selected: boolean; $disabled: boolean}>`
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
  opacity: ${({$disabled}) => ($disabled ? 0.72 : 1)};
`;

const FunctionActions = styled.div`
  display: flex;
  gap: 6px;
  align-items: center;
  flex-wrap: wrap;
`;

const InlineLabel = styled.label`
  display: flex;
  gap: 6px;
  align-items: center;
  font-size: 14px;
  cursor: pointer;
`;

const LegendItem = styled.span<{$color: string}>`
  &::before {
    content: '';
    display: inline-block;
    width: 9px;
    height: 9px;
    margin-right: 6px;
    border-radius: 50%;
    background: ${({$color}) => $color};
  }
`;

type ParentProps = {
  driver: DynamicDriver;
  signal: AbortSignal;
};

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.name === 'Error'
    ? error.message
    : fallback;
}

function radNorm(rad: number) {
  const full = Math.PI * 2;
  const normalized = rad % full;
  return normalized >= 0 ? normalized : normalized + full;
}

function radToDeg(rad: number) {
  return (360 * rad) / (Math.PI * 2);
}

export function DynamicKnobTab({driver, signal}: ParentProps) {
  const {t} = useTranslation();
  const hasPrefs = driver.supports('knobPrefs');
  const hasLayout = driver.supports('knobLayout');
  const [config, setConfig] = useState<KnobConfig>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [layoutBusy, setLayoutBusy] = useState(false);
  const [subtab, setSubtab] = useState<'prefs' | 'demo'>(
    hasPrefs ? 'prefs' : 'demo',
  );
  const [selectedId, setSelectedId] = useState(0);
  const alive = useRef(true);
  const layoutBusyRef = useRef(false);
  const prefVersion = useRef(0);
  const pendingPref = useRef<KnobPrefUpdate>();
  const prefTimer = useRef<number>();
  const reportError = useCallback(
    (message: string) => {
      if (alive.current && !signal.aborted) setError(message);
    },
    [signal],
  );

  function mergePref(updated: KnobPref) {
    setConfig((previous) => {
      if (!previous) return previous;
      return {
        ...previous,
        prefs: previous.prefs.map((pref) =>
          pref.layerId === updated.layerId
            ? {
                ...pref,
                ...updated,
                layerName: updated.layerName ?? pref.layerName,
              }
            : pref,
        ),
      };
    });
  }

  function applyLocalPref(patch: KnobPrefUpdate) {
    setConfig((previous) => {
      if (!previous) return previous;
      return {
        ...previous,
        prefs: previous.prefs.map((pref) =>
          pref.layerId === patch.layerId
            ? {
                ...pref,
                active: patch.active,
                ...(patch.mode !== undefined ? {mode: patch.mode} : {}),
                ...(patch.ppr !== undefined ? {ppr: patch.ppr} : {}),
                ...(patch.torqueLimit !== undefined
                  ? {torqueLimit: patch.torqueLimit}
                  : {}),
              }
            : pref,
        ),
      };
    });
  }

  function flushPref() {
    if (prefTimer.current !== undefined) {
      window.clearTimeout(prefTimer.current);
      prefTimer.current = undefined;
    }
    const patch = pendingPref.current;
    pendingPref.current = undefined;
    if (!patch || signal.aborted) return;
    const version = prefVersion.current;
    driver.knob.updatePref(patch).then(
      (updated) => {
        if (
          alive.current &&
          !signal.aborted &&
          version === prefVersion.current
        ) {
          mergePref(updated);
        }
      },
      (err) => {
        if (alive.current && !signal.aborted) {
          setError(errorMessage(err, 'Cannot update knob preferences.'));
        }
      },
    );
  }

  function queuePref(patch: KnobPrefUpdate, immediate = false) {
    if (pendingPref.current && pendingPref.current.layerId !== patch.layerId) {
      flushPref();
    }
    prefVersion.current++;
    applyLocalPref(patch);
    pendingPref.current = pendingPref.current
      ? {...pendingPref.current, ...patch}
      : patch;
    if (immediate) {
      flushPref();
    } else if (prefTimer.current === undefined) {
      prefTimer.current = window.setTimeout(flushPref, 100);
    }
  }

  async function applyLayout(nextPrefs: KnobPref[]) {
    if (!hasLayout || layoutBusyRef.current) return;
    flushPref();
    layoutBusyRef.current = true;
    setLayoutBusy(true);
    setError('');
    try {
      const updated = await driver.knob.setLayout({
        order: nextPrefs.map((pref) => pref.layerId),
        disabled: nextPrefs
          .filter((pref) => pref.disabled)
          .map((pref) => pref.layerId),
      });
      if (alive.current && !signal.aborted) setConfig(updated);
    } catch (err) {
      if (alive.current && !signal.aborted) {
        setError(errorMessage(err, 'Cannot update knob layout.'));
      }
    } finally {
      layoutBusyRef.current = false;
      if (alive.current && !signal.aborted) setLayoutBusy(false);
    }
  }

  function movePref(index: number, delta: number) {
    if (!config) return;
    const target = index + delta;
    if (target < 0 || target >= config.prefs.length) return;
    const next = [...config.prefs];
    [next[index], next[target]] = [next[target], next[index]];
    void applyLayout(next);
  }

  function setPrefDisabled(layerId: number, disabled: boolean) {
    if (!config) return;
    void applyLayout(
      config.prefs.map((pref) =>
        pref.layerId === layerId ? {...pref, disabled} : pref,
      ),
    );
  }

  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    setLoading(true);
    setError('');
    driver.knob
      .getConfig()
      .then(
        (next) => {
          if (!cancelled) setConfig(next);
        },
        (err) => {
          if (!cancelled && !signal.aborted) {
            setError(errorMessage(err, 'Cannot read knob configuration.'));
          }
        },
      )
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      alive.current = false;
      if (prefTimer.current !== undefined) {
        window.clearTimeout(prefTimer.current);
        prefTimer.current = undefined;
      }
      pendingPref.current = undefined;
    };
  }, [driver, signal]);

  async function setDemo(demo: boolean) {
    setError('');
    const mode = demo ? MODE_INERTIA : MODE_ENCODER;
    try {
      const updated = await driver.knob.setDemoConfig({demo, mode});
      if (alive.current && !signal.aborted) setConfig(updated);
    } catch (err) {
      if (alive.current && !signal.aborted) {
        setError(errorMessage(err, 'Cannot change knob test mode.'));
      }
    }
  }

  async function changeDemoMode(mode: KnobMode) {
    setError('');
    try {
      const updated = await driver.knob.setDemoConfig({demo: true, mode});
      if (alive.current && !signal.aborted) setConfig(updated);
    } catch (err) {
      if (alive.current && !signal.aborted) {
        setError(errorMessage(err, 'Cannot change knob test mode.'));
      }
    }
  }

  if (!config) {
    return (
      <Panel>
        <h2>{t('Knob')}</h2>
        {loading ? (
          <StatusMessage role="status">
            {t('Loading knob settings…')}
          </StatusMessage>
        ) : (
          <ErrorMessage role="alert">{t(error)}</ErrorMessage>
        )}
      </Panel>
    );
  }

  const selectedPref =
    config.prefs.find((pref) => pref.layerId === selectedId) ?? config.prefs[0];
  const selectedLayer = selectedPref?.layerId ?? 0;
  const showSpring = driver.supports('knobSpringReport');
  const showSwitch = driver.supports('knobProfileSwitch');
  const prefModes = PREF_MODES.filter(
    (mode) =>
      (mode.value !== MODE_SPRING || showSpring) &&
      (mode.value !== MODE_SWITCH || showSwitch),
  );
  const demoModes = DEMO_MODES.filter(
    (mode) => mode.value !== MODE_SWITCH || showSwitch,
  );

  return (
    <div style={{display: 'grid', gap: '16px'}}>
      {hasPrefs && (
        <Tabs role="tablist">
          {(['prefs', 'demo'] as const).map((key) => (
            <TabButton
              key={key}
              type="button"
              role="tab"
              aria-selected={subtab === key}
              $active={subtab === key}
              onClick={() => {
                flushPref();
                setSubtab(key);
              }}
            >
              {key === 'prefs' ? t('Preferences') : t('Demo')}
            </TabButton>
          ))}
        </Tabs>
      )}
      {subtab === 'prefs' && hasPrefs ? (
        <Panel>
          <h2>{t('Preferences')}</h2>
          {config.demo && (
            <Notice>
              {t('Please disable test mode before making settings.')}
            </Notice>
          )}
          {!config.demo && (
            <>
              <Field as="div">
                <span>{t('Knob functions')}</span>
                <FieldBody>
                  <FunctionList>
                    {config.prefs.map((pref, index) => {
                      const name = pref.layerName ?? `Layer ${pref.layerId}`;
                      const disabled = Boolean(pref.disabled);
                      return (
                        <FunctionRow
                          key={pref.layerId}
                          $selected={selectedLayer === pref.layerId}
                          $disabled={disabled}
                        >
                          <SmallButton
                            type="button"
                            $active={selectedLayer === pref.layerId}
                            aria-pressed={selectedLayer === pref.layerId}
                            onClick={() => {
                              flushPref();
                              setSelectedId(pref.layerId);
                            }}
                          >
                            {name}
                          </SmallButton>
                          {hasLayout && (
                            <FunctionActions>
                              <SmallButton
                                type="button"
                                disabled={layoutBusy || index === 0}
                                aria-label={`${t('Move earlier')}: ${name}`}
                                title={t('Move earlier')}
                                onClick={() => movePref(index, -1)}
                              >
                                ↑
                              </SmallButton>
                              <SmallButton
                                type="button"
                                disabled={
                                  layoutBusy ||
                                  index === config.prefs.length - 1
                                }
                                aria-label={`${t('Move later')}: ${name}`}
                                title={t('Move later')}
                                onClick={() => movePref(index, 1)}
                              >
                                ↓
                              </SmallButton>
                              <InlineLabel>
                                <Checkbox
                                  checked={disabled}
                                  disabled={layoutBusy}
                                  aria-label={`${t('Disabled')}: ${name}`}
                                  onChange={(e) =>
                                    setPrefDisabled(
                                      pref.layerId,
                                      e.currentTarget.checked,
                                    )
                                  }
                                />
                                {t('Disabled')}
                              </InlineLabel>
                            </FunctionActions>
                          )}
                        </FunctionRow>
                      );
                    })}
                  </FunctionList>
                </FieldBody>
              </Field>
              {selectedPref?.disabled && (
                <Notice>{t('This knob function is disabled.')}</Notice>
              )}
              {selectedPref ? (
                <KnobPrefsEditor
                  pref={selectedPref}
                  modes={prefModes}
                  disabled={Boolean(selectedPref.disabled)}
                  onQueue={queuePref}
                />
              ) : (
                <Notice>{t('No knob layer preferences available.')}</Notice>
              )}
            </>
          )}
        </Panel>
      ) : (
        <KnobDemoPanel
          driver={driver}
          signal={signal}
          config={config}
          modes={demoModes}
          onToggleDemo={setDemo}
          onChangeMode={changeDemoMode}
          onError={reportError}
        />
      )}
      {error && <ErrorMessage role="alert">{t(error)}</ErrorMessage>}
    </div>
  );
}

type PrefsEditorProps = {
  pref: KnobPref;
  modes: readonly {value: KnobMode; label: string}[];
  disabled?: boolean;
  onQueue: (patch: KnobPrefUpdate, immediate?: boolean) => void;
};

function KnobPrefsEditor({
  pref,
  modes,
  disabled = false,
  onQueue,
}: PrefsEditorProps) {
  const {t} = useTranslation();
  const mode = pref.mode ?? MODE_DISABLE;
  const showSteps = mode !== MODE_SPRING && mode !== MODE_SWITCH;
  const showTorque = mode !== MODE_DISABLE;

  return (
    <>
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
      {showSteps && (
        <Field>
          <span>{t('Steps')}</span>
          <FieldBody>
            <Range
              min={8}
              max={96}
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
              min={0}
              max={3}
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
    </>
  );
}

type DemoProps = {
  driver: DynamicDriver;
  signal: AbortSignal;
  config: KnobConfig;
  modes: readonly {value: KnobMode; label: string}[];
  onToggleDemo: (demo: boolean) => void;
  onChangeMode: (mode: KnobMode) => void;
  onError: (message: string) => void;
};

function KnobDemoPanel({
  driver,
  signal,
  config,
  modes,
  onToggleDemo,
  onChangeMode,
  onError,
}: DemoProps) {
  const {t} = useTranslation();
  const [motor, setMotor] = useState<MotorState>();
  const [history, setHistory] = useState<MotorState[]>([]);
  const angleCanvas = useRef<HTMLCanvasElement>(null);
  const velocityCanvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    async function poll() {
      if (cancelled || signal.aborted) return;
      try {
        const state = await driver.motor.getState();
        if (cancelled) return;
        setMotor(state);
        setHistory((previous) => {
          const next = [...previous, state];
          if (next.length > 250) next.shift();
          return next;
        });
      } catch (err) {
        if (!cancelled && !signal.aborted) {
          onError(errorMessage(err, 'Cannot read knob motor state.'));
        }
        return;
      }
      if (!cancelled) timer = window.setTimeout(poll, 50);
    }
    poll();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [driver, signal, onError]);

  useEffect(() => {
    drawAngleChart(angleCanvas.current, history);
    drawVelocityChart(velocityCanvas.current, history);
  }, [history]);

  const precision = (value: number | undefined, digits: number) =>
    value === undefined ? '---' : value.toFixed(digits);
  const controlMode =
    motor?.controlMode === 0
      ? t('Torque')
      : motor?.controlMode === 1
        ? t('Velocity')
        : motor?.controlMode === 2
          ? t('Angle')
          : '---';
  const targetAngle =
    motor?.controlMode === 2
      ? `${precision(radToDeg(radNorm(motor.targetAngle)), 1)}°`
      : '---';

  return (
    <Panel>
      <h2>{t('Test mode')}</h2>
      <Field>
        <span>{t('Test mode')}</span>
        <FieldBody>
          <Checkbox
            checked={config.demo}
            onChange={(e) => onToggleDemo(e.currentTarget.checked)}
          />
          <span>{config.demo ? t('On') : t('Off')}</span>
        </FieldBody>
      </Field>
      <Notice>
        {t(
          'This feature is only for testing the motor in different modes. When enabled, the knob will pause reporting keys to prevent accidental input.',
        )}
      </Notice>
      <Segmented>
        {modes.map((item) => (
          <SmallButton
            key={item.value}
            type="button"
            $active={config.mode === item.value}
            disabled={!config.demo}
            onClick={() => onChangeMode(item.value)}
          >
            {t(item.label)}
          </SmallButton>
        ))}
      </Segmented>
      <MetricGrid>
        <Metric>
          <MetricLabel>{t('Control mode')}</MetricLabel>
          <MetricValue>{controlMode}</MetricValue>
        </Metric>
        <Metric>
          <MetricLabel>{t('Current angle')}</MetricLabel>
          <MetricValue>
            {motor
              ? `${precision(radToDeg(radNorm(motor.currentAngle)), 1)}°`
              : '---'}
          </MetricValue>
        </Metric>
        <Metric>
          <MetricLabel>{t('Current velocity')}</MetricLabel>
          <MetricValue>
            {motor ? `${precision(motor.currentVelocity, 2)} rad/s` : '---'}
          </MetricValue>
        </Metric>
        <Metric>
          <MetricLabel>{t('Target angle')}</MetricLabel>
          <MetricValue>{targetAngle}</MetricValue>
        </Metric>
        <Metric>
          <MetricLabel>{t('Target velocity')}</MetricLabel>
          <MetricValue>
            {motor ? `${precision(motor.targetVelocity, 2)} rad/s` : '---'}
          </MetricValue>
        </Metric>
        <Metric>
          <MetricLabel>{t('Target voltage')}</MetricLabel>
          <MetricValue>
            {motor ? `${precision(motor.targetVoltage, 3)} V` : '---'}
          </MetricValue>
        </Metric>
      </MetricGrid>
      <ControlRow>
        <ChartLegend>
          <LegendItem $color="#69b1ff">{t('Current angle')}</LegendItem>
          <LegendItem $color="#95de64">{t('Target angle')}</LegendItem>
        </ChartLegend>
      </ControlRow>
      <Chart ref={angleCanvas} width={960} height={180} />
      <ControlRow>
        <ChartLegend>
          <LegendItem $color="#ffd666">{t('Current velocity')}</LegendItem>
          <LegendItem $color="#ff7875">{t('Target velocity')}</LegendItem>
        </ChartLegend>
      </ControlRow>
      <Chart ref={velocityCanvas} width={960} height={180} />
    </Panel>
  );
}

function pathFor(
  context: CanvasRenderingContext2D,
  count: number,
  width: number,
  height: number,
  value: (index: number) => number | undefined,
) {
  context.beginPath();
  let started = false;
  const middle = height / 2;
  for (let index = 0; index < count; index++) {
    const sample = value(index);
    if (sample === undefined) {
      started = false;
      continue;
    }
    const x = count <= 1 ? width : (index / (count - 1)) * width;
    const y = middle - sample * height * 0.4;
    if (!started) {
      context.moveTo(x, y);
      started = true;
    } else {
      context.lineTo(x, y);
    }
  }
  context.stroke();
}

function prepareChart(canvas: HTMLCanvasElement | null) {
  if (!canvas) return;
  const context = canvas.getContext('2d');
  if (!context) return;
  const {width, height} = canvas;
  context.clearRect(0, 0, width, height);
  context.lineWidth = 2;
  context.strokeStyle = 'rgba(128, 128, 128, 0.35)';
  context.beginPath();
  for (let row = 1; row < 4; row++) {
    const y = (height / 4) * row;
    context.moveTo(0, y);
    context.lineTo(width, y);
  }
  context.stroke();
}

function drawAngleChart(
  canvas: HTMLCanvasElement | null,
  history: MotorState[],
) {
  prepareChart(canvas);
  if (!canvas) return;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.strokeStyle = '#69b1ff';
  pathFor(context, history.length, canvas.width, canvas.height, (index) =>
    Math.sin(history[index].currentAngle),
  );
  context.strokeStyle = '#95de64';
  pathFor(context, history.length, canvas.width, canvas.height, (index) =>
    history[index].controlMode === 2
      ? Math.sin(history[index].targetAngle)
      : undefined,
  );
}

function drawVelocityChart(
  canvas: HTMLCanvasElement | null,
  history: MotorState[],
) {
  prepareChart(canvas);
  if (!canvas) return;
  const context = canvas.getContext('2d');
  if (!context) return;
  const clamp = (value: number) => Math.max(-100, Math.min(100, value)) / 100;
  context.strokeStyle = '#ffd666';
  pathFor(context, history.length, canvas.width, canvas.height, (index) =>
    clamp(history[index].currentVelocity),
  );
  context.strokeStyle = '#ff7875';
  pathFor(context, history.length, canvas.width, canvas.height, (index) =>
    clamp(history[index].targetVelocity),
  );
}
