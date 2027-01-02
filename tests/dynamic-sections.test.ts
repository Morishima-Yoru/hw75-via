import {expect, test} from 'bun:test';
import {
  DYNAMIC_SECTIONS,
  DYNAMIC_SECTION_KEYS,
  dynamicSection,
  dynamicTabs,
  dynamicVisibleSections,
  resolveDynamicTab,
} from '../src/utils/dynamic-sections';
import type {DynamicDriver, DynamicFeature} from '../src/utils/zmkx';

function driverWith(...supported: DynamicFeature[]) {
  return {
    supports: (feature: DynamicFeature) => supported.includes(feature),
  } as unknown as DynamicDriver;
}

test('orders the section catalog from E-Ink through Device', () => {
  const expected = ['eink', 'rgb', 'knob', 'screen', 'settings', 'device'];
  expect(DYNAMIC_SECTIONS.map((section) => section.key)).toEqual(expected);
  expect(DYNAMIC_SECTION_KEYS).toEqual(expected);
});

test('exposes complete, unique metadata for every section', () => {
  const keys = DYNAMIC_SECTIONS.map((section) => section.key);
  expect(new Set(keys).size).toBe(keys.length);
  expect(DYNAMIC_SECTION_KEYS).toEqual(keys);
  for (const section of DYNAMIC_SECTIONS) {
    expect(dynamicSection(section.key)).toEqual(section);
    expect(section.label.length).toBeGreaterThan(0);
    expect(section.blurb.length).toBeGreaterThan(0);
    expect(section.icon.iconName.length).toBeGreaterThan(0);
  }
});

test('gates each section on its capability and keeps catalog order', () => {
  expect(dynamicTabs(driverWith('eink'))).toEqual(['eink', 'device']);
  expect(dynamicTabs(driverWith('rgb'))).toEqual(['rgb', 'device']);
  expect(dynamicTabs(driverWith('knob'))).toEqual(['knob', 'device']);
  expect(dynamicTabs(driverWith('screen'))).toEqual([
    'screen',
    'settings',
    'device',
  ]);
  expect(dynamicTabs(driverWith())).toEqual(['device']);
});

test('combines capability gates and always includes device', () => {
  expect(dynamicTabs(driverWith('screen', 'eink'))).toEqual([
    'eink',
    'screen',
    'settings',
    'device',
  ]);
  expect(dynamicTabs(driverWith('knob', 'rgb'))).toEqual([
    'rgb',
    'knob',
    'device',
  ]);
  expect(dynamicTabs(driverWith('eink', 'rgb', 'knob', 'screen'))).toEqual([
    'eink',
    'rgb',
    'knob',
    'screen',
    'settings',
    'device',
  ]);
});

test('filters section metadata for available tabs in catalog order', () => {
  expect(
    dynamicVisibleSections(['device', 'eink', 'knob']).map(
      (section) => section.key,
    ),
  ).toEqual(['eink', 'knob', 'device']);
  expect(dynamicVisibleSections([])).toEqual([]);
  expect(dynamicVisibleSections(DYNAMIC_SECTION_KEYS)).toEqual(
    DYNAMIC_SECTIONS,
  );
});

test('resolves requested tabs against availability with device fallback', () => {
  const tabs = dynamicTabs(driverWith('eink', 'screen'));
  expect(resolveDynamicTab(tabs, 'screen')).toBe('screen');
  expect(resolveDynamicTab(tabs, 'settings')).toBe('settings');
  expect(resolveDynamicTab(tabs, 'device')).toBe('device');
  expect(resolveDynamicTab(tabs, 'rgb')).toBe('eink');
  expect(resolveDynamicTab(tabs, 'unknown')).toBe('eink');
  expect(resolveDynamicTab(['device'], 'eink')).toBe('device');
  expect(resolveDynamicTab([], 'eink')).toBe('device');
  expect(resolveDynamicTab([], 'unknown')).toBe('device');
});
