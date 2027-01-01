import {useCallback, useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import {
  useDynamicOperation,
  type DynamicOperation,
} from 'src/utils/dynamic-resource';
import {
  useKnobConfig,
  type DynamicResourceHost,
} from 'src/utils/dynamic-resource-host';
import {
  KNOB_MODE_IDS,
  knobDemoModeOptions,
  type KnobModeOption,
} from 'src/utils/knob-domain';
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
  host: DynamicResourceHost;
};

function radNorm(rad: number) {
  const full = Math.PI * 2;
  const normalized = rad % full;
  return normalized >= 0 ? normalized : normalized + full;
}

function radToDeg(rad: number) {
  return (360 * rad) / (Math.PI * 2);
}

export function DynamicDemoTab({driver, signal, host}: Props) {
  const {t} = useTranslation();
  const {resource} = useKnobConfig(host);
  const [motorError, setMotorError] = useState('');
  const configOperation = useDynamicOperation(resource, {
    errorMessage: 'Cannot change knob test mode.',
    singleFlight: false,
  });
  // Polling does not render busy state, so avoid subscribing on every tick.
  const pollOperationRef = useRef<DynamicOperation<KnobConfig> | null>(null);
  if (!pollOperationRef.current) {
    pollOperationRef.current = resource.operation({
      errorMessage: 'Cannot read knob motor state.',
      clearErrorOnStart: false,
      onError: setMotorError,
    });
  }
  const pollOperation = pollOperationRef.current;
  const readMotorState = useCallback(
    () =>
      pollOperation.run(() => driver.motor.getState(), {
        apply: (value) => value,
      }),
    // Restart polling when the session signal changes.
    [driver, pollOperation, signal],
  );
  const {value: config, loading, error} = resource;

  async function setDemo(demo: boolean) {
    const mode = demo ? KNOB_MODE_IDS.inertia : KNOB_MODE_IDS.encoder;
    setMotorError('');
    await configOperation.run(() => driver.knob.setDemoConfig({demo, mode}));
  }

  async function changeDemoMode(mode: KnobMode) {
    setMotorError('');
    await configOperation.run(() =>
      driver.knob.setDemoConfig({demo: true, mode}),
    );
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

  const demoModes = knobDemoModeOptions((feature) => driver.supports(feature));
  const displayError = error || motorError;

  return (
    <div style={{display: 'grid', gap: '16px'}}>
      <KnobDemoPanel
        config={config}
        modes={demoModes}
        onToggleDemo={setDemo}
        onChangeMode={changeDemoMode}
        onReadState={readMotorState}
      />
      {displayError && (
        <ErrorMessage role="alert">{t(displayError)}</ErrorMessage>
      )}
    </div>
  );
}

type DemoProps = {
  config: KnobConfig;
  modes: readonly KnobModeOption[];
  onToggleDemo: (demo: boolean) => void;
  onChangeMode: (mode: KnobMode) => void;
  onReadState: () => Promise<MotorState | undefined>;
};

function KnobDemoPanel({
  config,
  modes,
  onToggleDemo,
  onChangeMode,
  onReadState,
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
      if (cancelled) return;
      const state = await onReadState();
      if (cancelled || state === undefined) return;
      setMotor(state);
      setHistory((previous) => {
        const next = [...previous, state];
        if (next.length > 250) next.shift();
        return next;
      });
      if (!cancelled) timer = window.setTimeout(poll, 50);
    }
    poll();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [onReadState]);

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
