import {useCallback, useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import type {
  DynamicDriver,
  KnobConfig,
  KnobMode,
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
  Segmented,
  SmallButton,
  StatusMessage,
} from './dynamic-ui';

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

const ChartLegend = styled.div`
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  font-size: 13px;
  opacity: 0.9;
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

type Props = {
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

export function DynamicDemoTab({driver, signal}: Props) {
  const {t} = useTranslation();
  const [config, setConfig] = useState<KnobConfig>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const alive = useRef(true);
  const reportError = useCallback(
    (message: string) => {
      if (alive.current && !signal.aborted) setError(message);
    },
    [signal],
  );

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
        <h2>{t('Demo')}</h2>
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

  const showSwitch = driver.supports('knobProfileSwitch');
  const demoModes = DEMO_MODES.filter(
    (mode) => mode.value !== MODE_SWITCH || showSwitch,
  );

  return (
    <div style={{display: 'grid', gap: '16px'}}>
      <KnobDemoPanel
        driver={driver}
        signal={signal}
        config={config}
        modes={demoModes}
        onToggleDemo={setDemo}
        onChangeMode={changeDemoMode}
        onError={reportError}
      />
      {error && <ErrorMessage role="alert">{t(error)}</ErrorMessage>}
    </div>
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
