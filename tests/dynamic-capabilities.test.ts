import {expect, test} from 'bun:test';
import {dynamicCapabilities} from '../src/utils/dynamic-capabilities';
import {dynamicTabs} from '../src/utils/dynamic-session';
import {FEATURES} from '../src/utils/zmkx-features';
import type {DynamicFeature} from '../src/utils/zmkx';

function driverWith(...supported: DynamicFeature[]) {
  return {
    supports: (feature: DynamicFeature) => supported.includes(feature),
  };
}

const ALL_FEATURES = FEATURES.map(({key}) => key);

test('reports every feature true when all features are supported', () => {
  const caps = dynamicCapabilities(driverWith(...ALL_FEATURES));
  for (const key of ALL_FEATURES) {
    expect(caps[key]).toBe(true);
  }
});

test('reports every feature false when none is supported', () => {
  const caps = dynamicCapabilities(driverWith());
  for (const key of ALL_FEATURES) {
    expect(caps[key]).toBe(false);
  }
});

test('reports exact booleans for a partial feature set', () => {
  const supported: DynamicFeature[] = ['eink', 'knobPrefs', 'screenVuStyle'];
  const caps = dynamicCapabilities(driverWith(...supported));
  for (const key of ALL_FEATURES) {
    expect(caps[key]).toBe(supported.includes(key));
  }
});

test('contains every FEATURES key', () => {
  const caps = dynamicCapabilities(driverWith('rgb'));
  expect(Object.keys(caps).sort()).toEqual([...ALL_FEATURES].sort());
});

test('keeps tab availability and order for full and partial capabilities', () => {
  expect(dynamicTabs(driverWith('eink', 'rgb', 'knob', 'screen'))).toEqual([
    'eink',
    'rgb',
    'knob',
    'demo',
    'screen',
    'settings',
    'device',
  ]);
  expect(dynamicTabs(driverWith('screen', 'eink'))).toEqual([
    'eink',
    'screen',
    'settings',
    'device',
  ]);
  expect(dynamicTabs(driverWith('knob'))).toEqual(['knob', 'demo', 'device']);
  expect(dynamicTabs(driverWith('screen'))).toEqual([
    'screen',
    'settings',
    'device',
  ]);
  expect(dynamicTabs(driverWith())).toEqual(['device']);
});
