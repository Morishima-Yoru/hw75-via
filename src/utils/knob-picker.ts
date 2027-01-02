import {
  knobKeybindPatch,
  type KnobKeybindField,
  type KnobKeybindPatchResult,
} from './knob-keycode-format';
import type {KnobPref} from './zmkx-types';

export type KnobPickerTarget = {
  readonly layerId: number;
  readonly field: KnobKeybindField;
};

export type KnobPickerCommit =
  | KnobKeybindPatchResult
  | {ok: false; reason: 'missingLayer'};

function findPref(
  prefs: readonly KnobPref[],
  layerId: number,
): KnobPref | undefined {
  return prefs.find((pref) => pref.layerId === layerId);
}

export function resolveKnobSelection(
  prefs: readonly KnobPref[],
  selectedLayerId: number,
): KnobPref | undefined {
  return findPref(prefs, selectedLayerId) ?? prefs[0];
}

export function resolveKnobPickerPref(
  prefs: readonly KnobPref[],
  target: KnobPickerTarget,
): KnobPref | undefined {
  return findPref(prefs, target.layerId);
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
  preserveActive = false,
): KnobPickerCommit {
  const pref = resolveKnobPickerPref(prefs, target);
  if (!pref) return {ok: false, reason: 'missingLayer'};
  return knobKeybindPatch(pref, target.field, code, preserveActive);
}
