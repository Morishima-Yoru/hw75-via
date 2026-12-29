import {anyKeycodeToString} from './advanced-keys';
import {KNOB_LIMITS} from './zmkx-schema';

const textEncoder = new TextEncoder();

const MOUSE_KEY_NAMES = [
  'Mouse ↑',
  'Mouse ↓',
  'Mouse ←',
  'Mouse →',
  'Mouse Btn1',
  'Mouse Btn2',
  'Mouse Btn3',
  'Mouse Btn4',
  'Mouse Btn5',
  'Mouse Btn6',
  'Mouse Btn7',
  'Mouse Btn8',
  'Mouse Wh ↑',
  'Mouse Wh ↓',
] as const;

function mouseKeycodeName(base: number) {
  if (base >= 0xcd && base <= 0xda) return MOUSE_KEY_NAMES[base - 0xcd];
  if (base >= 0xf0 && base <= 0xf8) return MOUSE_KEY_NAMES[base - 0xf0];
  if (base === 0xf9) return MOUSE_KEY_NAMES[12];
  if (base === 0xfa) return MOUSE_KEY_NAMES[13];
  return undefined;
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

export type KnobLayerNameError = 'empty' | 'too-long';

export function checkKnobLayerName(value: string): {
  name: string;
  bytes: number;
  error: KnobLayerNameError | null;
} {
  const name = value.trim();
  const bytes = textEncoder.encode(name).length;
  if (!name) return {name, bytes, error: 'empty'};
  if (bytes > KNOB_LIMITS.layerNameMaxBytes) {
    return {name, bytes, error: 'too-long'};
  }
  return {name, bytes, error: null};
}
