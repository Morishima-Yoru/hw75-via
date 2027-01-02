import {expect, test} from 'bun:test';
import {
  applyRgbColorPatch,
  applyRgbIndicatorPatch,
  applyRgbIndicatorToData,
  applyRgbStatePatch,
  applyRgbStateToData,
  clampRgbSpeed,
  fromPickerColor,
  isValidRgbColor,
  mergeRgbStatePatches,
  PICKER_CHANNEL_MAX,
  RGB_COMMAND_IDS,
  RGB_EFFECT_IDS,
  RGB_SPEED_LIMITS,
  rgbEditGates,
  rgbEffectCapabilities,
  rgbEffectOptions,
  rgbFallbackControls,
  rgbIndicatorView,
  rgbSpeedCommands,
  toPickerColor,
  withRgbIndicator,
  withRgbState,
  type RgbData,
  type RgbStatePatch,
} from '../src/utils/rgb-domain';
import type {RgbEffect, RgbIndicator, RgbState} from '../src/utils/zmkx';

test('converts protocol hue and saturation to picker values with clamping', () => {
  expect(toPickerColor(0, 0)).toEqual({hue: 0, sat: 0});
  expect(toPickerColor(359, 100)).toEqual({hue: 255, sat: 255});
  expect(toPickerColor(180, 50)).toEqual({hue: 128, sat: 128});
  expect(toPickerColor(1, 1)).toEqual({hue: 1, sat: 3});
  expect(toPickerColor(2, 2)).toEqual({hue: 1, sat: 5});
  expect(toPickerColor(360, 120)).toEqual({hue: 255, sat: 255});
  expect(toPickerColor(-5, -1)).toEqual({hue: 0, sat: 0});
});

test('converts picker values to protocol hue and saturation with clamping', () => {
  expect(fromPickerColor(0, 0)).toEqual({hue: 0, saturation: 0});
  expect(fromPickerColor(255, 255)).toEqual({hue: 359, saturation: 100});
  expect(fromPickerColor(128, 128)).toEqual({hue: 180, saturation: 50});
  expect(fromPickerColor(300, -20)).toEqual({hue: 359, saturation: 0});
});

test('round-trips picker and protocol channels within quantization error', () => {
  for (let hue = 0; hue <= PICKER_CHANNEL_MAX; hue++) {
    const protocol = fromPickerColor(hue, 0);
    expect(toPickerColor(protocol.hue, 0).hue).toBe(hue);
  }
  for (let hue = 0; hue <= 359; hue++) {
    const picker = toPickerColor(hue, 0);
    expect(Math.abs(fromPickerColor(picker.hue, 0).hue - hue)).toBeLessThanOrEqual(
      1,
    );
  }
  for (let saturation = 0; saturation <= 100; saturation++) {
    const picker = toPickerColor(0, saturation);
    expect(fromPickerColor(0, picker.sat).saturation).toBe(saturation);
  }
  for (let sat = 0; sat <= PICKER_CHANNEL_MAX; sat++) {
    const protocol = fromPickerColor(0, sat);
    expect(
      Math.abs(toPickerColor(0, protocol.saturation).sat - sat),
    ).toBeLessThanOrEqual(1);
  }
});

test('exposes one effect metadata table for both selects', () => {
  expect(RGB_EFFECT_IDS).toEqual({
    solid: 0,
    breathe: 1,
    spectrum: 2,
    swirl: 3,
  });
  expect(rgbEffectOptions()).toEqual([
    {value: 0, label: 'Solid'},
    {value: 1, label: 'Breathe'},
    {value: 2, label: 'Spectrum'},
    {value: 3, label: 'Swirl'},
  ]);
});

test('derives hue and brightness capabilities from the effect table', () => {
  expect(rgbEffectCapabilities(RGB_EFFECT_IDS.solid)).toEqual({
    hueAdjustable: true,
    brightnessAdjustable: true,
  });
  expect(rgbEffectCapabilities(RGB_EFFECT_IDS.breathe)).toEqual({
    hueAdjustable: true,
    brightnessAdjustable: false,
  });
  expect(rgbEffectCapabilities(RGB_EFFECT_IDS.spectrum)).toEqual({
    hueAdjustable: false,
    brightnessAdjustable: true,
  });
  expect(rgbEffectCapabilities(RGB_EFFECT_IDS.swirl)).toEqual({
    hueAdjustable: false,
    brightnessAdjustable: true,
  });
  expect(rgbEffectCapabilities(undefined)).toEqual({
    hueAdjustable: true,
    brightnessAdjustable: true,
  });
  expect(rgbEffectCapabilities(99 as RgbEffect)).toEqual({
    hueAdjustable: true,
    brightnessAdjustable: true,
  });
});

test('composes color patches without dropping unchanged channels', () => {
  expect(applyRgbColorPatch(undefined, {b: 80})).toEqual({h: 0, s: 0, b: 80});

  let color = applyRgbColorPatch({h: 10, s: 20, b: 30}, {b: 70});
  color = applyRgbColorPatch(color, {h: 120, s: undefined});
  expect(color).toEqual({h: 120, s: 20, b: 70});
});

test('composes successive RGB state patches without stale fields', () => {
  const initial: RgbState = {
    on: true,
    color: {h: 10, s: 20, b: 30},
    effect: 1,
  };

  let state = applyRgbStatePatch(initial, {color: {b: 80}});
  expect(state).toEqual({on: true, color: {h: 10, s: 20, b: 80}, effect: 1});

  state = applyRgbStatePatch(state, {color: {h: 200, s: 40}});
  expect(state).toEqual({
    on: true,
    color: {h: 200, s: 40, b: 80},
    effect: 1,
  });

  state = applyRgbStatePatch(state, {effect: 3});
  expect(state).toEqual({
    on: true,
    color: {h: 200, s: 40, b: 80},
    effect: 3,
  });

  state = applyRgbStatePatch(state, {on: false});
  expect(state).toEqual({
    on: false,
    color: {h: 200, s: 40, b: 80},
    effect: 3,
  });

  expect(
    applyRgbStatePatch(initial, {
      on: undefined,
      effect: undefined,
      color: {b: 60},
    }),
  ).toEqual({on: true, color: {h: 10, s: 20, b: 60}, effect: 1});
});

test('defaults missing RGB state and color fields without losing options', () => {
  expect(applyRgbStatePatch(undefined, {})).toEqual({on: false});
  expect(applyRgbStatePatch({on: true}, {color: {s: 50}})).toEqual({
    on: true,
    color: {h: 0, s: 50, b: 0},
  });
  expect(applyRgbStatePatch({on: false, effect: 2}, {})).toEqual({
    on: false,
    effect: 2,
  });
  expect(
    applyRgbStatePatch({on: true, color: {h: 1, s: 2, b: 3}}, {color: {}}),
  ).toEqual({on: true, color: {h: 1, s: 2, b: 3}});
});

test('merges RGB state patches keeping pending values as the base', () => {
  const next = {color: {b: 80}};
  expect(mergeRgbStatePatches(undefined, next)).toBe(next);

  expect(
    mergeRgbStatePatches({color: {h: 10}}, {color: {s: 20, b: 30}}),
  ).toEqual({color: {h: 10, s: 20, b: 30}});
  expect(
    mergeRgbStatePatches({on: true, color: {h: 10}}, {color: {s: 20}}),
  ).toEqual({on: true, color: {h: 10, s: 20}});
  expect(
    mergeRgbStatePatches({on: true, color: {h: 10}}, {color: {h: 200}}),
  ).toEqual({on: true, color: {h: 200}});
  expect(mergeRgbStatePatches({effect: 1}, {color: {b: 80}})).toEqual({
    effect: 1,
    color: {b: 80},
  });
  expect(mergeRgbStatePatches({on: true}, {on: false, effect: 2})).toEqual({
    on: false,
    effect: 2,
  });
  expect(mergeRgbStatePatches({color: {h: 10}}, {})).toEqual({
    color: {h: 10},
  });
  expect(mergeRgbStatePatches({}, {color: {s: 50}})).toEqual({
    color: {s: 50},
  });

  const withoutColor = mergeRgbStatePatches({on: true}, {effect: 2});
  expect('color' in withoutColor).toBe(false);
});

test('applies RGB speed patches without dropping existing fields', () => {
  const initial: RgbState = {on: true, effect: 1, speed: 3};
  expect(applyRgbStatePatch(initial, {speed: 5})).toEqual({
    on: true,
    effect: 1,
    speed: 5,
  });
  expect(applyRgbStatePatch(initial, {speed: undefined})).toEqual(initial);
  expect(applyRgbStatePatch(initial, {effect: 2})).toEqual({
    on: true,
    effect: 2,
    speed: 3,
  });
  expect(mergeRgbStatePatches({speed: 2, on: true}, {speed: 4})).toEqual({
    speed: 4,
    on: true,
  });
});

test('composes RGB data containers through domain helpers', () => {
  const state: RgbState = {on: true, color: {h: 10, s: 20, b: 30}, effect: 1};
  const indicator = {
    enable: true,
    brightness: 60,
    hue: 120,
    saturation: 100,
    effect: 1 as const,
  };

  const loadedState = withRgbState(undefined, state);
  expect(loadedState).toEqual({state});

  const patchedState: RgbData = applyRgbStateToData(loadedState, {
    color: {h: 200},
  });
  expect(patchedState).toEqual({
    state: {on: true, color: {h: 200, s: 20, b: 30}, effect: 1},
  });

  const loadedIndicator = withRgbIndicator(patchedState, indicator);
  expect(loadedIndicator).toEqual({...patchedState, indicator});

  const patchedIndicator = applyRgbIndicatorToData(loadedIndicator, {
    enable: false,
    brightness: 20,
  });
  expect(patchedIndicator).toEqual({
    state: patchedState.state,
    indicator: {...indicator, enable: false, brightness: 20},
  });
});

test('merged RGB state patches compose like sequential apply calls', () => {
  const previousStates: (RgbState | undefined)[] = [
    undefined,
    {on: false},
    {on: true, color: {h: 10, s: 20, b: 30}, effect: 1},
  ];
  const patches: RgbStatePatch[] = [
    {},
    {on: true},
    {on: false},
    {effect: 2},
    {color: {h: 120}},
    {color: {s: 50, b: 80}},
    {color: {h: 200, s: 10}},
    {on: true, effect: 3, color: {b: 60}},
    {speed: 2},
    {speed: 5},
  ];
  for (const previous of previousStates) {
    for (const first of patches) {
      for (const second of patches) {
        const label = JSON.stringify({previous, first, second});
        expect(
          applyRgbStatePatch(previous, mergeRgbStatePatches(first, second)),
          label,
        ).toEqual(
          applyRgbStatePatch(applyRgbStatePatch(previous, first), second),
        );
      }
    }
  }
});

test('merges partial indicator patches while preserving untouched fields', () => {
  const indicator = {
    enable: true,
    brightness: 60,
    hue: 120,
    saturation: 100,
    effect: 1 as const,
  };
  expect(applyRgbIndicatorPatch(indicator, {brightness: 90})).toEqual({
    ...indicator,
    brightness: 90,
  });
  expect(applyRgbIndicatorPatch(indicator, {hue: 10, saturation: 20})).toEqual(
    {...indicator, hue: 10, saturation: 20},
  );
  expect(applyRgbIndicatorPatch(undefined, {enable: true})).toEqual({
    enable: true,
  });
});

test('derives indicator view defaults for the editor', () => {
  expect(rgbIndicatorView(undefined)).toEqual({
    on: false,
    brightness: 0,
    hue: 120,
    saturation: 100,
    effect: 0,
  });
  expect(
    rgbIndicatorView({
      enable: true,
      brightness: 90,
      hue: 10,
      saturation: 20,
      effect: 2,
    }),
  ).toEqual({
    on: true,
    brightness: 90,
    hue: 10,
    saturation: 20,
    effect: 2,
  });
});

test('maps RGB command ids to the protocol commands', () => {
  expect(RGB_COMMAND_IDS).toEqual({
    on: 1,
    off: 2,
    hueIncrease: 3,
    hueDecrease: 4,
    saturationIncrease: 5,
    saturationDecrease: 6,
    brightnessIncrease: 7,
    brightnessDecrease: 8,
    speedIncrease: 9,
    speedDecrease: 10,
    effectNext: 11,
    effectPrevious: 12,
  });
});

test('clamps RGB speed and maps deltas to relative commands', () => {
  expect(RGB_SPEED_LIMITS).toEqual({min: 1, max: 5, default: 3});
  expect(clampRgbSpeed(0)).toBe(1);
  expect(clampRgbSpeed(3)).toBe(3);
  expect(clampRgbSpeed(9)).toBe(5);
  expect(clampRgbSpeed(2.6)).toBe(3);
  expect(clampRgbSpeed(Number.NaN)).toBe(3);
  expect(clampRgbSpeed(Number.POSITIVE_INFINITY)).toBe(3);

  expect(rgbSpeedCommands(3, 5)).toEqual([
    RGB_COMMAND_IDS.speedIncrease,
    RGB_COMMAND_IDS.speedIncrease,
  ]);
  expect(rgbSpeedCommands(5, 2)).toEqual([
    RGB_COMMAND_IDS.speedDecrease,
    RGB_COMMAND_IDS.speedDecrease,
    RGB_COMMAND_IDS.speedDecrease,
  ]);
  expect(rgbSpeedCommands(3, 3)).toEqual([]);
  expect(rgbSpeedCommands(0, 10)).toEqual([
    RGB_COMMAND_IDS.speedIncrease,
    RGB_COMMAND_IDS.speedIncrease,
    RGB_COMMAND_IDS.speedIncrease,
    RGB_COMMAND_IDS.speedIncrease,
  ]);
});

test('derives RGB edit gates for missing, off, and lit states per effect capability', () => {
  const allOff = {
    stateReady: false,
    enabled: false,
    hueAdjustable: false,
    brightnessAdjustable: false,
    effectEnabled: false,
    speed: false,
    indicatorReady: false,
    indicatorEffect: false,
    indicatorColor: false,
    indicatorBrightness: false,
  };
  expect(rgbEditGates(undefined, undefined)).toEqual(allOff);

  const off = rgbEditGates(
    {on: false, effect: RGB_EFFECT_IDS.solid},
    undefined,
  );
  expect(off).toEqual({...allOff, stateReady: true});

  const lit = rgbEditGates(
    {on: true, effect: RGB_EFFECT_IDS.solid},
    undefined,
  );
  expect(lit).toEqual({
    ...allOff,
    stateReady: true,
    enabled: true,
    hueAdjustable: true,
    brightnessAdjustable: true,
    effectEnabled: true,
    speed: true,
  });

  const breathe = rgbEditGates(
    {on: true, effect: RGB_EFFECT_IDS.breathe},
    undefined,
  );
  expect({
    hueAdjustable: breathe.hueAdjustable,
    brightnessAdjustable: breathe.brightnessAdjustable,
    effectEnabled: breathe.effectEnabled,
  }).toEqual({
    hueAdjustable: true,
    brightnessAdjustable: false,
    effectEnabled: true,
  });

  for (const effect of [RGB_EFFECT_IDS.spectrum, RGB_EFFECT_IDS.swirl]) {
    const gated = rgbEditGates({on: true, effect}, undefined);
    expect({
      hueAdjustable: gated.hueAdjustable,
      brightnessAdjustable: gated.brightnessAdjustable,
      effectEnabled: gated.effectEnabled,
    }).toEqual({
      hueAdjustable: false,
      brightnessAdjustable: true,
      effectEnabled: true,
    });
  }

  const unknown = rgbEditGates({on: true, effect: 99 as RgbEffect}, undefined);
  expect(unknown.hueAdjustable).toBe(true);
  expect(unknown.brightnessAdjustable).toBe(true);
});

test('derives RGB indicator edit gates from the indicator state', () => {
  const indicatorGates = (indicator: RgbIndicator | undefined) => {
    const {indicatorReady, indicatorEffect, indicatorColor, indicatorBrightness} =
      rgbEditGates({on: true}, indicator);
    return {indicatorReady, indicatorEffect, indicatorColor, indicatorBrightness};
  };

  expect(indicatorGates(undefined)).toEqual({
    indicatorReady: false,
    indicatorEffect: false,
    indicatorColor: false,
    indicatorBrightness: false,
  });
  expect(indicatorGates({enable: false, brightness: 50})).toEqual({
    indicatorReady: true,
    indicatorEffect: false,
    indicatorColor: false,
    indicatorBrightness: false,
  });
  expect(indicatorGates({enable: true, brightness: 50})).toEqual({
    indicatorReady: true,
    indicatorEffect: true,
    indicatorColor: true,
    indicatorBrightness: true,
  });
});

test('maps fallback RGB rows to relative commands gated by effect capabilities', () => {
  const commands = rgbFallbackControls(
    rgbEditGates(undefined, undefined),
  ).map(({id, decrease, increase}) => ({id, decrease, increase}));
  expect(commands).toEqual([
    {
      id: 'hue',
      decrease: RGB_COMMAND_IDS.hueDecrease,
      increase: RGB_COMMAND_IDS.hueIncrease,
    },
    {
      id: 'saturation',
      decrease: RGB_COMMAND_IDS.saturationDecrease,
      increase: RGB_COMMAND_IDS.saturationIncrease,
    },
    {
      id: 'brightness',
      decrease: RGB_COMMAND_IDS.brightnessDecrease,
      increase: RGB_COMMAND_IDS.brightnessIncrease,
    },
    {
      id: 'effect',
      decrease: RGB_COMMAND_IDS.effectPrevious,
      increase: RGB_COMMAND_IDS.effectNext,
    },
  ]);

  const enabledRows = (effect: RgbEffect, on = true) =>
    rgbFallbackControls(rgbEditGates({on, effect}, undefined)).map(
      ({id, enabled}) => [id, enabled],
    );

  expect(enabledRows(RGB_EFFECT_IDS.solid)).toEqual([
    ['hue', true],
    ['saturation', true],
    ['brightness', true],
    ['effect', true],
  ]);
  expect(enabledRows(RGB_EFFECT_IDS.breathe)).toEqual([
    ['hue', true],
    ['saturation', true],
    ['brightness', false],
    ['effect', true],
  ]);
  for (const effect of [RGB_EFFECT_IDS.spectrum, RGB_EFFECT_IDS.swirl]) {
    expect(enabledRows(effect)).toEqual([
      ['hue', false],
      ['saturation', false],
      ['brightness', true],
      ['effect', true],
    ]);
  }
  expect(enabledRows(RGB_EFFECT_IDS.solid, false)).toEqual([
    ['hue', false],
    ['saturation', false],
    ['brightness', false],
    ['effect', false],
  ]);
  expect(
    rgbFallbackControls(rgbEditGates(undefined, undefined)).map(
      (row) => row.enabled,
    ),
  ).toEqual([false, false, false, false]);
});

test('validates RGB color channels', () => {
  expect(isValidRgbColor({h: 0, s: 0, b: 0})).toBe(true);
  expect(isValidRgbColor({h: 359, s: 100, b: 100})).toBe(true);
  expect(isValidRgbColor({h: 360, s: 50, b: 50})).toBe(false);
  expect(isValidRgbColor({h: 10, s: 101, b: 50})).toBe(false);
  expect(isValidRgbColor({h: 10, s: 50, b: -1})).toBe(false);
  expect(isValidRgbColor({h: 10.5, s: 50, b: 50})).toBe(false);
  expect(isValidRgbColor({h: '10', s: 50, b: 50})).toBe(false);
  expect(isValidRgbColor(null)).toBe(false);
});
