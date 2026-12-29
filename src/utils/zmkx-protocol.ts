import {deviceCodec} from './zmkx-device-codec';
import {imageCodec} from './zmkx-image-codec';
import {knobCodec} from './zmkx-knob-codec';
import {motorCodec} from './zmkx-motor-codec';
import {rgbCodec} from './zmkx-rgb-codec';
import {screenCodec} from './zmkx-screen-codec';

export const zmkxCodec = {
  device: deviceCodec,
  motor: motorCodec,
  knob: knobCodec,
  rgb: rgbCodec,
  screen: screenCodec,
  image: imageCodec,
} as const;

export {featureLabel, isKnownFeatureId} from './zmkx-features';
export {
  KNOB_LIMITS,
  RGB_INDICATOR_LIMITS,
  SCREEN_LIMITS,
  VU_STYLE_MAX_BYTES,
} from './zmkx-schema';
export {SCREEN_PAGES} from './zmkx-types';
