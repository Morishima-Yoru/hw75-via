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

const CURRENT_ANGLE_LABEL = 'Current angle';
const TARGET_ANGLE_LABEL = 'Target angle';
const CURRENT_VELOCITY_LABEL = 'Current velocity';
const TARGET_VELOCITY_LABEL = 'Target velocity';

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

function fixedValue(
  value: number | undefined,
  digits: number,
  unit: string,
): TelemetryMetricValue {
  return {
    kind: 'text',
    text: value === undefined ? '---' : `${value.toFixed(digits)}${unit}`,
  };
}

export function telemetryMetrics(
  motor: MotorState | undefined,
): readonly TelemetryMetric[] {
  return [
    {
      id: 'controlMode',
      label: 'Control mode',
      value: controlModeValue(motor),
    },
    {
      id: 'currentAngle',
      label: CURRENT_ANGLE_LABEL,
      value: fixedValue(currentAngleDegrees(motor), 1, '°'),
    },
    {
      id: 'currentVelocity',
      label: CURRENT_VELOCITY_LABEL,
      value: fixedValue(motor?.currentVelocity, 2, ' rad/s'),
    },
    {
      id: 'targetAngle',
      label: TARGET_ANGLE_LABEL,
      value: fixedValue(targetAngleDegrees(motor), 1, '°'),
    },
    {
      id: 'targetVelocity',
      label: TARGET_VELOCITY_LABEL,
      value: fixedValue(motor?.targetVelocity, 2, ' rad/s'),
    },
    {
      id: 'targetVoltage',
      label: 'Target voltage',
      value: fixedValue(motor?.targetVoltage, 3, ' V'),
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
    label: CURRENT_ANGLE_LABEL,
    color: '#69b1ff',
    sample: currentAngleSample,
  },
  {
    key: 'targetAngle',
    label: TARGET_ANGLE_LABEL,
    color: '#95de64',
    sample: targetAngleSample,
  },
];

export const VELOCITY_CHART_SERIES: readonly TelemetrySeries[] = [
  {
    key: 'currentVelocity',
    label: CURRENT_VELOCITY_LABEL,
    color: '#ffd666',
    sample: currentVelocitySample,
  },
  {
    key: 'targetVelocity',
    label: TARGET_VELOCITY_LABEL,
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
