import {knobKeybindPatch, type KnobKeybindField} from './knob-keycode-format';
import type {KnobPref, KnobPrefUpdate} from './zmkx-types';

export type KnobPickerTarget = {
  readonly layerId: number;
  readonly field: KnobKeybindField;
};

export type KnobPickerCommit =
  | {ok: true; patch: KnobPrefUpdate; immediate: true}
  | {ok: false; reason: 'missingLayer' | 'unsupportedKeycode'};

export function resolveKnobSelection(
  prefs: readonly KnobPref[],
  selectedLayerId: number,
): KnobPref | undefined {
  return prefs.find((pref) => pref.layerId === selectedLayerId) ?? prefs[0];
}

export function resolveKnobPickerPref(
  prefs: readonly KnobPref[],
  target: KnobPickerTarget,
): KnobPref | undefined {
  return prefs.find((pref) => pref.layerId === target.layerId);
}

export function knobPickerKeycode(
  prefs: readonly KnobPref[],
  target: KnobPickerTarget,
): number | undefined {
  return resolveKnobPickerPref(prefs, target)?.[target.field];
}

export function commitKnobPicker(
  prefs: readonly KnobPref[],
  target: KnobPickerTarget,
  code: number,
): KnobPickerCommit {
  const pref = resolveKnobPickerPref(prefs, target);
  if (!pref) return {ok: false, reason: 'missingLayer'};
  return knobKeybindPatch(pref, target.field, code);
}
