import {knobPrefEditPatch} from './knob-domain';
import {knobLayerNameError, type KnobLayerNameError} from './zmkx-schema';
import type {KnobPref, KnobPrefUpdate} from './zmkx-types';

const textEncoder = new TextEncoder();

export type KnobLayerNameCheck = {
  name: string;
  bytes: number;
  error: KnobLayerNameError | null;
};

export function checkKnobLayerName(value: string): KnobLayerNameCheck {
  const name = value.trim();
  const bytes = textEncoder.encode(name).length;
  return {name, bytes, error: knobLayerNameError(name, bytes)};
}

export type KnobLayerNameLabels = {keybind: string};

export function knobLayerDisplayName(
  pref: Pick<KnobPref, 'layerId' | 'layerName'>,
  labels: KnobLayerNameLabels,
): string {
  const name = pref.layerName?.trim();
  if (name) return name;
  return pref.layerId === 0
    ? labels.keybind
    : `${labels.keybind} ${pref.layerId + 1}`;
}

export type KnobLayerNameDraft = {
  readonly draft: string;
  readonly bytes: number;
  readonly error: KnobLayerNameError | null;
};

export type KnobLayerNameCommit =
  | {
      status: 'saved';
      state: KnobLayerNameDraft;
      patch: KnobPrefUpdate;
      immediate: true;
    }
  | {
      status: 'unchanged';
      state: KnobLayerNameDraft;
      patch: null;
      immediate: false;
    }
  | {
      status: 'invalid';
      state: KnobLayerNameDraft;
      patch: null;
      immediate: false;
    };

function draftFrom(pref: Pick<KnobPref, 'layerName'>): KnobLayerNameDraft {
  const draft = pref.layerName ?? '';
  return {draft, bytes: checkKnobLayerName(draft).bytes, error: null};
}

export function createKnobLayerNameDraft(
  pref: Pick<KnobPref, 'layerName'>,
): KnobLayerNameDraft {
  return draftFrom(pref);
}

export function revertKnobLayerName(
  pref: Pick<KnobPref, 'layerName'>,
): KnobLayerNameDraft {
  return draftFrom(pref);
}

export function editKnobLayerName(value: string): KnobLayerNameDraft {
  const check = checkKnobLayerName(value);
  return {
    draft: value,
    bytes: check.bytes,
    error: check.error === 'too-long' ? check.error : null,
  };
}

export function commitKnobLayerName(
  state: KnobLayerNameDraft,
  pref: KnobPref,
  preserveActive = false,
): KnobLayerNameCommit {
  const check = checkKnobLayerName(state.draft);
  if (check.error) {
    return {
      status: 'invalid',
      state: {draft: state.draft, bytes: check.bytes, error: check.error},
      patch: null,
      immediate: false,
    };
  }
  const normalized: KnobLayerNameDraft = {
    draft: check.name,
    bytes: check.bytes,
    error: null,
  };
  if (check.name === (pref.layerName ?? '')) {
    return {
      status: 'unchanged',
      state: normalized,
      patch: null,
      immediate: false,
    };
  }
  return {
    status: 'saved',
    state: normalized,
    patch: knobPrefEditPatch(pref, {layerName: check.name}, preserveActive),
    immediate: true,
  };
}
