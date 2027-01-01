import {splitKnobPrefs} from './knob-domain';
import {knobIconGlyph} from './knob-icons';
import {RGB_EFFECT_IDS, rgbIndicatorView} from './rgb-domain';
import {screenView} from './screen-view';
import type {
  KnobConfig,
  RgbIndicator,
  RgbState,
  ScreenConfig,
} from './zmkx-types';

export type OledSlot = {
  readonly index: number;
  readonly layerId: number;
  readonly icon: string;
  readonly selected: boolean;
};

export type OledModel =
  | {readonly page: 0; readonly slots: readonly OledSlot[]}
  | {readonly page: 1}
  | {readonly page: 2};

export function buildOledModel({
  screen,
  knob,
  selectedLayerId,
}: {
  screen?: ScreenConfig;
  knob?: KnobConfig;
  selectedLayerId?: number;
}): OledModel {
  const page = screen ? (screenView(screen).currentPage ?? 0) : 0;
  if (page !== 0) return {page};
  const prefs = knob ? splitKnobPrefs(knob.prefs).enabled : [];
  return {
    page: 0,
    // deferred: firmware does not expose the active knob layer; the preview
    // follows the selected editor function until firmware readback exists.
    slots: prefs.slice(0, 4).map((pref, index) => ({
      index,
      layerId: pref.layerId,
      icon: knobIconGlyph(pref.icon),
      selected: pref.layerId === selectedLayerId,
    })),
  };
}

export type RgbDiagramModel = {
  readonly underglowOn: boolean;
  readonly underglowColor: string;
  readonly glowOpacity: number;
  readonly glowClass: string;
  readonly glowDuration: string;
  readonly indicatorOn: boolean;
  readonly indicatorFill: string;
  readonly buttonFill: string;
};

const INDICATOR_OFF_FILL =
  'color-mix(in srgb, var(--color_label) 45%, transparent)';

export function buildRgbDiagramModel({
  connected,
  state,
  indicator,
}: {
  connected: boolean;
  state?: RgbState;
  indicator?: RgbIndicator;
}): RgbDiagramModel {
  const underglowOn = connected && Boolean(state?.on);
  const color = state?.color;
  const hue = color?.h ?? 0;
  const saturation = color?.s ?? 0;
  const brightness = Math.min(100, Math.max(0, color?.b ?? 0));
  const underglowColor = `hsl(${hue} ${saturation}% 50%)`;
  const glowOpacity = underglowOn ? 0.35 + 0.65 * (brightness / 100) : 0;
  const glowClass =
    state?.effect === RGB_EFFECT_IDS.breathe
      ? 'dynamic-glow-breathe'
      : state?.effect === RGB_EFFECT_IDS.spectrum
        ? 'dynamic-glow-spectrum'
        : state?.effect === RGB_EFFECT_IDS.swirl
          ? 'dynamic-glow-swirl'
          : '';

  const indicatorView = rgbIndicatorView(indicator);
  const indicatorOn = connected && indicatorView.on;
  let indicatorFill = INDICATOR_OFF_FILL;
  if (indicatorOn) {
    const percent = Math.min(100, Math.max(0, (indicatorView.brightness / 255) * 100));
    const strength = Math.max(30, Math.round(100 - (100 - percent) * 0.45));
    indicatorFill = `color-mix(in srgb, hsl(${indicatorView.hue} ${indicatorView.saturation}% 50%) ${strength}%, #14161a)`;
  }

  return {
    underglowOn,
    underglowColor,
    glowOpacity,
    glowClass,
    glowDuration: '4.5s',
    indicatorOn,
    indicatorFill,
    buttonFill: underglowOn ? underglowColor : INDICATOR_OFF_FILL,
  };
}
