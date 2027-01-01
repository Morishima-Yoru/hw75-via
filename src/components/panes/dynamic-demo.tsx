import {useCallback, useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import {dynamicCapabilities} from 'src/utils/dynamic-capabilities';
import {dynamicFailureMessage} from 'src/utils/dynamic-failure';
import {useDynamicOperation} from 'src/utils/dynamic-resource';
import {
  useKnobConfig,
  type DynamicResourceHost,
} from 'src/utils/dynamic-resource-host';
import {
  KNOB_MODE_IDS,
  knobDemoModeOptions,
  type KnobModeOption,
} from 'src/utils/knob-domain';
import {
  createMotorTelemetrySampler,
  DEFAULT_TELEMETRY_HISTORY_LIMIT,
  DEFAULT_TELEMETRY_INTERVAL_MS,
} from 'src/utils/motor-telemetry';
import {
  ANGLE_CHART_SERIES,
  chartSeriesPoints,
  telemetryMetrics,
  VELOCITY_CHART_SERIES,
  type TelemetrySeries,
} from 'src/utils/motor-telemetry-view';
import {resourceView} from 'src/utils/resource-view';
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
  host: DynamicResourceHost;
};

export function DynamicDemoTab({driver, host}: Props) {
  const {t} = useTranslation();
  const caps = dynamicCapabilities(driver);
  const {resource} = useKnobConfig(host);
  const [motorError, setMotorError] = useState('');
  const configOperation = useDynamicOperation(resource, {
    errorMessage: 'Cannot change knob test mode.',
    singleFlight: false,
  });
  const readMotorState = useCallback(async () => {
    const state = await driver.motor.getState();
    return resource.isActive() ? state : undefined;
  }, [driver, resource]);
  const handleMotorSample = useCallback(() => {
    if (resource.isActive()) setMotorError('');
  }, [resource]);
  const handleMotorError = useCallback(
    (error: unknown) => {
      if (resource.isActive()) {
        setMotorError(
          dynamicFailureMessage(error, 'Cannot read knob motor state.'),
        );
      }
    },
    [resource],
  );
  const view = resourceView(resource);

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

  if (view.phase !== 'ready') {
    return (
      <Panel>
        <h2>{t('Demo')}</h2>
        {view.phase === 'loading' && (
          <StatusMessage role="status">
            {t('Loading knob settings…')}
          </StatusMessage>
        )}
        {view.phase === 'failed' && (
          <ErrorMessage role="alert">{t(view.error)}</ErrorMessage>
        )}
      </Panel>
    );
  }

  const config = view.value;
  const demoModes = knobDemoModeOptions((feature) => caps[feature]);
  const displayError = view.error || motorError;

  return (
    <div style={{display: 'grid', gap: '16px'}}>
      <KnobDemoPanel
        config={config}
        modes={demoModes}
        onToggleDemo={setDemo}
        onChangeMode={changeDemoMode}
        onReadState={readMotorState}
        onReadSuccess={handleMotorSample}
        onReadError={handleMotorError}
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
  onReadSuccess: () => void;
  onReadError: (error: unknown) => void;
};

function KnobDemoPanel({
  config,
  modes,
  onToggleDemo,
  onChangeMode,
  onReadState,
  onReadSuccess,
  onReadError,
}: DemoProps) {
  const {t} = useTranslation();
  const [motor, setMotor] = useState<MotorState>();
  const [history, setHistory] = useState<readonly MotorState[]>([]);
  const angleCanvas = useRef<HTMLCanvasElement>(null);
  const velocityCanvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const sampler = createMotorTelemetrySampler({
      read: onReadState,
      intervalMs: DEFAULT_TELEMETRY_INTERVAL_MS,
      historyLimit: DEFAULT_TELEMETRY_HISTORY_LIMIT,
      onSample(state, nextHistory) {
        setMotor(state);
        setHistory(nextHistory);
        onReadSuccess();
      },
      onError: onReadError,
    });
    sampler.start();
    return () => sampler.stop();
  }, [onReadState, onReadSuccess, onReadError]);

  useEffect(() => {
    drawChart(angleCanvas.current, history, ANGLE_CHART_SERIES);
    drawChart(velocityCanvas.current, history, VELOCITY_CHART_SERIES);
  }, [history]);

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
        {telemetryMetrics(motor).map((metric) => (
          <Metric key={metric.id}>
            <MetricLabel>{t(metric.label)}</MetricLabel>
            <MetricValue>
              {metric.value.kind === 'label'
                ? t(metric.value.key)
                : metric.value.text}
            </MetricValue>
          </Metric>
        ))}
      </MetricGrid>
      <ControlRow>
        <ChartLegend>
          {ANGLE_CHART_SERIES.map((series) => (
            <LegendItem key={series.key} $color={series.color}>
              {t(series.label)}
            </LegendItem>
          ))}
        </ChartLegend>
      </ControlRow>
      <Chart ref={angleCanvas} width={960} height={180} />
      <ControlRow>
        <ChartLegend>
          {VELOCITY_CHART_SERIES.map((series) => (
            <LegendItem key={series.key} $color={series.color}>
              {t(series.label)}
            </LegendItem>
          ))}
        </ChartLegend>
      </ControlRow>
      <Chart ref={velocityCanvas} width={960} height={180} />
    </Panel>
  );
}

function pathFor(
  context: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  history: readonly MotorState[],
  series: TelemetrySeries,
) {
  context.beginPath();
  let started = false;
  for (const point of chartSeriesPoints(
    history,
    canvas.width,
    canvas.height,
    series,
  )) {
    if (!point) {
      started = false;
      continue;
    }
    if (!started) {
      context.moveTo(point.x, point.y);
      started = true;
    } else {
      context.lineTo(point.x, point.y);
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

function drawChart(
  canvas: HTMLCanvasElement | null,
  history: readonly MotorState[],
  series: readonly TelemetrySeries[],
) {
  prepareChart(canvas);
  if (!canvas) return;
  const context = canvas.getContext('2d');
  if (!context) return;
  for (const item of series) {
    context.strokeStyle = item.color;
    pathFor(context, canvas, history, item);
  }
}
