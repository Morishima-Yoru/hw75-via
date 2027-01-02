import {expect, test} from 'bun:test';
import {
  currentAngleSample,
  currentVelocitySample,
  targetAngleSample,
  targetVelocitySample,
} from '../src/utils/motor-telemetry';
import {
  ANGLE_CHART_SERIES,
  chartSeriesPoints,
  telemetryMetrics,
  VELOCITY_CHART_SERIES,
  type TelemetryMetricId,
  type TelemetryMetricValue,
} from '../src/utils/motor-telemetry-view';
import type {MotorState} from '../src/utils/zmkx';

function motorState(overrides: Partial<MotorState> = {}): MotorState {
  return {
    timestamp: 0,
    controlMode: 2,
    currentAngle: 0,
    currentVelocity: 0,
    targetAngle: 0,
    targetVelocity: 0,
    targetVoltage: 0,
    ...overrides,
  };
}

function metricValue(
  state: MotorState | undefined,
  id: TelemetryMetricId,
): TelemetryMetricValue {
  const metric = telemetryMetrics(state).find((item) => item.id === id);
  if (!metric) throw new Error(`missing metric: ${id}`);
  return metric.value;
}

test('reports all metrics as missing without motor state', () => {
  expect(telemetryMetrics(undefined)).toEqual([
    {
      id: 'controlMode',
      label: 'Control mode',
      value: {kind: 'text', text: '---'},
    },
    {
      id: 'currentAngle',
      label: 'Current angle',
      value: {kind: 'text', text: '---'},
    },
    {
      id: 'currentVelocity',
      label: 'Current velocity',
      value: {kind: 'text', text: '---'},
    },
    {
      id: 'targetAngle',
      label: 'Target angle',
      value: {kind: 'text', text: '---'},
    },
    {
      id: 'targetVelocity',
      label: 'Target velocity',
      value: {kind: 'text', text: '---'},
    },
    {
      id: 'targetVoltage',
      label: 'Target voltage',
      value: {kind: 'text', text: '---'},
    },
  ]);
});

test('labels control mode metrics and falls back for unknown modes', () => {
  expect(metricValue(motorState({controlMode: 0}), 'controlMode')).toEqual({
    kind: 'label',
    key: 'Torque',
  });
  expect(metricValue(motorState({controlMode: 1}), 'controlMode')).toEqual({
    kind: 'label',
    key: 'Velocity',
  });
  expect(metricValue(motorState({controlMode: 2}), 'controlMode')).toEqual({
    kind: 'label',
    key: 'Angle',
  });
  expect(
    metricValue(
      motorState({controlMode: 3 as MotorState['controlMode']}),
      'controlMode',
    ),
  ).toEqual({
    kind: 'text',
    text: '---',
  });
});

test('formats current and target angles in angle control mode', () => {
  const state = motorState({
    controlMode: 2,
    currentAngle: -Math.PI / 2,
    targetAngle: Math.PI * 2 + Math.PI / 2,
  });
  expect(metricValue(state, 'currentAngle')).toEqual({
    kind: 'text',
    text: '270.0°',
  });
  expect(metricValue(state, 'targetAngle')).toEqual({
    kind: 'text',
    text: '90.0°',
  });
});

test('hides target angle outside angle control mode', () => {
  const state = motorState({
    controlMode: 1,
    currentAngle: Math.PI,
    targetAngle: Math.PI,
  });
  expect(metricValue(state, 'currentAngle')).toEqual({
    kind: 'text',
    text: '180.0°',
  });
  expect(metricValue(state, 'targetAngle')).toEqual({
    kind: 'text',
    text: '---',
  });
});

test('formats velocity and voltage metric values', () => {
  const state = motorState({
    currentVelocity: 1.236,
    targetVelocity: -0.5,
    targetVoltage: 3.3,
  });
  expect(metricValue(state, 'currentVelocity')).toEqual({
    kind: 'text',
    text: '1.24 rad/s',
  });
  expect(metricValue(state, 'targetVelocity')).toEqual({
    kind: 'text',
    text: '-0.50 rad/s',
  });
  expect(metricValue(state, 'targetVoltage')).toEqual({
    kind: 'text',
    text: '3.300 V',
  });
});

test('defines the angle chart series', () => {
  expect(
    ANGLE_CHART_SERIES.map(({key, label, color}) => ({key, label, color})),
  ).toEqual([
    {key: 'currentAngle', label: 'Current angle', color: '#69b1ff'},
    {key: 'targetAngle', label: 'Target angle', color: '#95de64'},
  ]);
  expect(ANGLE_CHART_SERIES.map(({sample}) => sample)).toEqual([
    currentAngleSample,
    targetAngleSample,
  ]);
});

test('defines the velocity chart series', () => {
  expect(
    VELOCITY_CHART_SERIES.map(({key, label, color}) => ({key, label, color})),
  ).toEqual([
    {key: 'currentVelocity', label: 'Current velocity', color: '#ffd666'},
    {key: 'targetVelocity', label: 'Target velocity', color: '#ff7875'},
  ]);
  expect(VELOCITY_CHART_SERIES.map(({sample}) => sample)).toEqual([
    currentVelocitySample,
    targetVelocitySample,
  ]);
});

test('maps angle series points and leaves gaps for inactive target angle', () => {
  const history = [
    motorState({
      controlMode: 2,
      currentAngle: 0,
      targetAngle: 0,
    }),
    motorState({
      controlMode: 2,
      currentAngle: Math.PI / 2,
      targetAngle: -Math.PI / 2,
    }),
    motorState({
      controlMode: 1,
      currentAngle: (Math.PI * 3) / 2,
      targetAngle: 0,
    }),
  ];
  expect(chartSeriesPoints(history, 100, 50, ANGLE_CHART_SERIES[0])).toEqual([
    {x: 0, y: 25},
    {x: 50, y: 5},
    {x: 100, y: 45},
  ]);
  expect(chartSeriesPoints(history, 100, 50, ANGLE_CHART_SERIES[1])).toEqual([
    {x: 0, y: 25},
    {x: 50, y: 45},
    undefined,
  ]);
});
