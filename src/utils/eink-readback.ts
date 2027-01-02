import {frameFromBits, monochrome} from './eink-image';
import type {EinkOptions, EinkRestore} from './eink-job';
import type {EinkMemory} from './eink-memory';
import type {EinkState} from './zmkx-types';

export type EinkLocalMemory = Pick<EinkMemory, 'source' | 'options'>;

function clampThreshold(value: number) {
  return Math.min(255, Math.max(0, Math.round(value)));
}

function sameBits(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) {
    if (a[index] !== b[index]) return false;
  }
  return true;
}

export function einkRestoreFromState(
  state: EinkState,
  memory?: EinkLocalMemory,
): EinkRestore | undefined {
  if (!state.present) {
    if (!memory) return undefined;
    return {
      ...(memory.source ? {source: memory.source} : {}),
      options: memory.options,
    };
  }
  const options: EinkOptions = {
    threshold: clampThreshold(state.threshold),
    invert: state.invert,
    dither: state.dither,
  };
  let source = memory?.source;
  if (source) {
    try {
      const rendered = monochrome(
        source.pixels,
        options.threshold,
        options.invert,
        options.dither,
      );
      if (!sameBits(rendered.bits, state.bits)) source = undefined;
    } catch {
      source = undefined;
    }
  }
  if (source) return {source, options, ack: state.id};
  return {frame: frameFromBits(state.bits), options, ack: state.id};
}
