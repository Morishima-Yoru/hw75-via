import {expect, test} from 'bun:test';
import {
  buildOledModel,
  buildRgbDiagramModel,
} from '../src/utils/dynamic-module-view';
import {DEFAULT_KNOB_ICON, knobIconGlyph} from '../src/utils/knob-icons';
import type {KnobConfig, ScreenConfig} from '../src/utils/zmkx-types';

function knobConfig(): KnobConfig {
  return {
    demo: false,
    mode: 2,
    prefs: [
      {layerId: 0, active: true, layerName: 'Zero', icon: 0xf101},
      {layerId: 1, active: true, layerName: 'One', disabled: true, icon: 0xf102},
      {layerId: 2, active: true, layerName: 'Two', icon: 0xf103},
      {layerId: 3, active: true, layerName: 'Three'},
      {layerId: 4, active: true, layerName: 'Four', icon: 0xf104},
      {layerId: 5, active: true, layerName: 'Five', icon: 0xf105},
    ],
  };
}

const screen = (page: ScreenConfig['page']): ScreenConfig => ({
  longPressMs: 500,
  heatHalfLifeMs: 400,
  wpmWindowS: 5,
  page,
  pageOrder: [0, 1, 2],
  pageDisabled: [],
});

test('OLED page 0 shows four enabled functions in layout order', () => {
  const model = buildOledModel({
    screen: screen(0),
    knob: knobConfig(),
    selectedLayerId: 2,
  });
  expect(model.page).toBe(0);
  if (model.page !== 0) return;
  expect(model.slots.map((slot) => slot.layerId)).toEqual([0, 2, 3, 4]);
  expect(model.slots.map((slot) => slot.selected)).toEqual([
    false,
    true,
    false,
    false,
  ]);
  expect(model.slots[0].icon).toBe(knobIconGlyph(0xf101));
  expect(model.slots[2].icon).toBe(knobIconGlyph(DEFAULT_KNOB_ICON));
});

test('OLED ignores disabled prefs and uses fallback page when absent', () => {
  const config = knobConfig();
  config.prefs[0].disabled = true;
  const model = buildOledModel({
    screen: screen(0),
    knob: config,
    selectedLayerId: 1,
  });
  if (model.page !== 0) throw new Error('expected page 0');
  expect(model.slots.map((slot) => slot.layerId)).toEqual([2, 3, 4, 5]);
  expect(model.slots.some((slot) => slot.selected)).toBe(false);

  const fallback = buildOledModel({
    screen: undefined,
    knob: undefined,
    selectedLayerId: 0,
  });
  expect(fallback.page).toBe(0);
  if (fallback.page === 0) expect(fallback.slots).toEqual([]);
});

test('OLED follows the configured page for VU and Pet previews', () => {
  expect(buildOledModel({screen: screen(1), knob: knobConfig(), selectedLayerId: 0}).page).toBe(1);
  expect(buildOledModel({screen: screen(2), knob: knobConfig(), selectedLayerId: 0}).page).toBe(2);
});

test('OLED marks the firmware active knob layer over the editor selection', () => {
  const model = buildOledModel({
    screen: screen(0),
    knob: {...knobConfig(), activeLayer: 2},
    selectedLayerId: 0,
  });
  if (model.page !== 0) throw new Error('expected page 0');
  expect(model.slots.map((slot) => slot.selected)).toEqual([
    false,
    true,
    false,
    false,
  ]);
});

test('RGB diagram model reflects connected underglow state and effects', () => {
  const model = buildRgbDiagramModel({
    connected: true,
    state: {on: true, color: {h: 120, s: 100, b: 50}, effect: 1},
    indicator: {enable: true, brightness: 255, hue: 20, saturation: 80},
  });
  expect(model.underglowOn).toBe(true);
  expect(model.underglowColor).toBe('hsl(120 100% 50%)');
  expect(model.glowOpacity).toBeCloseTo(0.675);
  expect(model.glowClass).toBe('dynamic-glow-breathe');
  expect(model.indicatorOn).toBe(true);
  expect(model.indicatorFill).toContain('hsl(20 80% 50%)');
  expect(model.buttonFill).toBe('hsl(120 100% 50%)');

  const spectrum = buildRgbDiagramModel({
    connected: true,
    state: {on: true, effect: 2},
  });
  expect(spectrum.glowClass).toBe('dynamic-glow-spectrum');
  const swirl = buildRgbDiagramModel({
    connected: true,
    state: {on: true, effect: 3},
  });
  expect(swirl.glowClass).toBe('dynamic-glow-swirl');
});

test('RGB diagram model turns off in disconnected or off states', () => {
  const disconnected = buildRgbDiagramModel({
    connected: false,
    state: {on: true, effect: 1},
    indicator: {enable: true, brightness: 255},
  });
  expect(disconnected.underglowOn).toBe(false);
  expect(disconnected.glowOpacity).toBe(0);
  expect(disconnected.indicatorOn).toBe(false);
  expect(disconnected.buttonFill).toContain('color-mix');

  const empty = buildRgbDiagramModel({connected: true});
  expect(empty.underglowOn).toBe(false);
  expect(empty.glowOpacity).toBe(0);
  expect(empty.indicatorOn).toBe(false);
  expect(empty.indicatorFill).toContain('color-mix');
  expect(empty.buttonFill).toContain('color-mix');
});
