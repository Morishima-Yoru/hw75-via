import {anyKeycodeToString} from './advanced-keys';
import {knobPrefEditPatch} from './knob-domain';
import {knobLayerNameError} from './zmkx-schema';
import type {KnobPref, KnobPrefUpdate} from './zmkx-types';

const textEncoder = new TextEncoder();

const MOUSE_KEYCODE_NAMES: Record<number, string> = {
  0xcd: 'Mouse ↑',
  0xce: 'Mouse ↓',
  0xcf: 'Mouse ←',
  0xd0: 'Mouse →',
  0xd1: 'Mouse Btn1',
  0xd2: 'Mouse Btn2',
  0xd3: 'Mouse Btn3',
  0xd4: 'Mouse Btn4',
  0xd5: 'Mouse Btn5',
  0xd6: 'Mouse Btn6',
  0xd7: 'Mouse Btn7',
  0xd8: 'Mouse Btn8',
  0xd9: 'Mouse Wh ↑',
  0xda: 'Mouse Wh ↓',
  0xf0: 'Mouse ↑',
  0xf1: 'Mouse ↓',
  0xf2: 'Mouse ←',
  0xf3: 'Mouse →',
  0xf4: 'Mouse Btn1',
  0xf5: 'Mouse Btn2',
  0xf6: 'Mouse Btn3',
  0xf7: 'Mouse Btn4',
  0xf8: 'Mouse Btn5',
  0xf9: 'Mouse Wh ↑',
  0xfa: 'Mouse Wh ↓',
};

function mouseKeycodeName(code: number): string | undefined {
  return MOUSE_KEYCODE_NAMES[code];
}

const SUPPORTED_CONSUMER_CODES = new Set([
  0xa5, 0xa6, 0xa8, 0xa9, 0xaa, 0xab, 0xac, 0xad, 0xae, 0xb0, 0xbb, 0xbc, 0xbd,
  0xbe,
]);

// Movement, buttons and vertical wheel only; horizontal wheel and acceleration
// are not guaranteed by the firmware keybind contract.
const SUPPORTED_MOUSE_CODES = new Set([
  0xcd, 0xce, 0xcf, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9,
  0xda, 0xf0, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa,
]);

export function isKeybindKeycode(code: number) {
  if (!Number.isInteger(code) || code < 0 || code > 0x1fff) return false;
  if (code === 0) return true;
  if (SUPPORTED_MOUSE_CODES.has(code)) return true;
  const base = code & 0xff;
  if ((base >= 0x04 && base <= 0xa4) || (base >= 0xe0 && base <= 0xe7)) {
    return true;
  }
  return SUPPORTED_CONSUMER_CODES.has(base);
}

export type KnobKeybindField = 'keyUp' | 'keyDown';

export type KnobKeybindPatchResult =
  | {ok: true; patch: KnobPrefUpdate; immediate: true}
  | {ok: false; reason: 'unsupportedKeycode'};

export function knobKeybindPatch(
  target: KnobPref | number,
  field: KnobKeybindField,
  code: number,
): KnobKeybindPatchResult {
  if (!isKeybindKeycode(code)) {
    return {ok: false, reason: 'unsupportedKeycode'};
  }
  const pref =
    typeof target === 'number' ? {layerId: target, active: true} : target;
  return {
    ok: true,
    patch: knobPrefEditPatch(
      pref,
      field === 'keyUp' ? {keyUp: code} : {keyDown: code},
    ),
    immediate: true,
  };
}

export function formatKnobKeycode(
  code: number | undefined,
  basicKeyToByte: Record<string, number>,
  byteToKey: Record<number, string>,
  unassigned: string,
) {
  if (!code) return unassigned;
  const mouseName = mouseKeycodeName(code);
  try {
    const name = anyKeycodeToString(code, basicKeyToByte, byteToKey);
    if (name) {
      return mouseName && name.startsWith('KC_MS_') ? mouseName : name;
    }
  } catch {
    // Fall through to the mouse fallback and hex formatting below.
  }
  if (mouseName) return mouseName;
  return `0x${code.toString(16).toUpperCase()}`;
}

export function checkKnobLayerName(value: string): {
  name: string;
  bytes: number;
  error: ReturnType<typeof knobLayerNameError>;
} {
  const name = value.trim();
  const bytes = textEncoder.encode(name).length;
  return {name, bytes, error: knobLayerNameError(name, bytes)};
}
