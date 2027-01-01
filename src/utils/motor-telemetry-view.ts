import {
  ANGLE_CONTROL_MODE,
  chartPoints,
  currentAngleDegrees,
  currentAngleSample,
  currentVelocitySample,
  targetAngleDegrees,
  targetAngleSample,
  targetVelocitySample,
  type ChartPoint,
} from './motor-telemetry';
import type {MotorState} from './zmkx';

export type TelemetryMetricId =
  | 'controlMode'
  | 'currentAngle'
  | 'currentVelocity'
  | 'targetAngle'
  | 'targetVelocity'
  | 'targetVoltage';

export type TelemetryMetricValue =
  | {readonly kind: 'label'; readonly key: string}
  | {readonly kind: 'text'; readonly text: string};

export type TelemetryMetric = {
  readonly id: TelemetryMetricId;
  readonly label: string;
  readonly value: TelemetryMetricValue;
};

function controlModeValue(motor: MotorState | undefined): TelemetryMetricValue {
  if (motor?.controlMode === 0) return {kind: 'label', key: 'Torque'};
  if (motor?.controlMode === 1) return {kind: 'label', key: 'Velocity'};
  if (motor?.controlMode === ANGLE_CONTROL_MODE) {
    return {kind: 'label', key: 'Angle'};
  }
  return {kind: 'text', text: '---'};
}

function degreesValue(degrees: number | undefined): TelemetryMetricValue {
  return {
    kind: 'text',
    text: degrees === undefined ? '---' : `${degrees.toFixed(1)}°`,
  };
}

export function telemetryMetrics(
  motor: MotorState | undefined,
): readonly TelemetryMetric[] {
  const currentAngle = currentAngleDegrees(motor);
  const targetAngle = targetAngleDegrees(motor);
  return [
    {
      id: 'controlMode',
      label: 'Control mode',
      value: controlModeValue(motor),
    },
    {
      id: 'currentAngle',
      label: 'Current angle',
      value: degreesValue(currentAngle),
    },
    {
      id: 'currentVelocity',
      label: 'Current velocity',
      value: {
        kind: 'text',
        text: motor ? `${motor.currentVelocity.toFixed(2)} rad/s` : '---',
      },
    },
    {
      id: 'targetAngle',
      label: 'Target angle',
      value: degreesValue(targetAngle),
    },
    {
      id: 'targetVelocity',
      label: 'Target velocity',
      value: {
        kind: 'text',
        text: motor ? `${motor.targetVelocity.toFixed(2)} rad/s` : '---',
      },
    },
    {
      id: 'targetVoltage',
      label: 'Target voltage',
      value: {
        kind: 'text',
        text: motor ? `${motor.targetVoltage.toFixed(3)} V` : '---',
      },
    },
  ];
}

export type TelemetrySeriesKey =
  'currentAngle' | 'targetAngle' | 'currentVelocity' | 'targetVelocity';

export type TelemetrySeries = {
  readonly key: TelemetrySeriesKey;
  readonly label: string;
  readonly color: string;
  readonly sample: (state: MotorState) => number | undefined;
};

export const ANGLE_CHART_SERIES: readonly TelemetrySeries[] = [
  {
    key: 'currentAngle',
    label: 'Current angle',
    color: '#69b1ff',
    sample: currentAngleSample,
  },
  {
    key: 'targetAngle',
    label: 'Target angle',
    color: '#95de64',
    sample: targetAngleSample,
  },
];

export const VELOCITY_CHART_SERIES: readonly TelemetrySeries[] = [
  {
    key: 'currentVelocity',
    label: 'Current velocity',
    color: '#ffd666',
    sample: currentVelocitySample,
  },
  {
    key: 'targetVelocity',
    label: 'Target velocity',
    color: '#ff7875',
    sample: targetVelocitySample,
  },
];

export function chartSeriesPoints(
  history: readonly MotorState[],
  width: number,
  height: number,
  series: TelemetrySeries,
): Array<ChartPoint | undefined> {
  return chartPoints(history.length, width, height, (index) =>
    series.sample(history[index]),
  );
}
