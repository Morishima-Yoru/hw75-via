import type {
  VIAItem,
  VIAItemSlice,
  VIAMenu,
  VIASubmenu,
  VIASubmenuSlice,
} from '@the-via/reader';
import type {ConnectedDevice} from 'src/types/types';
import type {KeyboardAPI} from 'src/utils/keyboard-api';

export const HW75_LED_COUNT = 104;
const LED_COUNT = HW75_LED_COUNT;
const MAP_BYTES = Math.ceil(LED_COUNT / 4);
const SIGNATURE = [0x75, 8, LED_COUNT];
const MAP_ID = 20;
const IDENTIFY_ID = 21;
const LAYOUT_ID = 22;
const CALIBRATION_ID = 23;
const CALIBRATION_COMMIT_ID = 24;
const LAYOUT_CHUNK_LEDS = 6;
const LAYOUT_BYTES_PER_LED = 4;
const LAYOUT_VERSION = 1;
const LAYOUT_VERSION_OFFSET = 1 + LAYOUT_CHUNK_LEDS * LAYOUT_BYTES_PER_LED;
const CALIBRATION_CHUNK_LEDS = 27;
const CALIBRATION_VERSION = 1;
const CALIBRATION_VERSION_OFFSET = 1 + CALIBRATION_CHUNK_LEDS;
const CALIBRATION_CHUNK_BYTES = CALIBRATION_VERSION_OFFSET + 1;
const MATRIX_COLUMNS = 16;
const MATRIX_CELLS = 6 * MATRIX_COLUMNS;

export type HW75LedPosition = {
  slot: number;
  x: number;
  y: number;
  matrixCode: number | null;
  flags: number;
};

export type HW75LedRegion = 'top' | 'bottom' | 'right' | 'unclassified';

const LED_COORDINATE_WIDTH = 224;
const KEYBOARD_Y_OFFSET = 14;
const BOTTOM_LED_Y_SCALE = 2;
const BOTTOM_LED_Y_OFFSET = 8;

export const HW75_CALIBRATION_DEBUG_KEY = 'hw75_calibration_debug';

export function isHW75CalibrationDebugEnabled(
  search: string,
  stored: string | null,
): boolean {
  const requested = new URLSearchParams(search).get(HW75_CALIBRATION_DEBUG_KEY);
  return requested !== null ? requested === '1' : stored === '1';
}

export function readHW75CalibrationDebug(): boolean {
  const search = window.location.search;
  const enabled = isHW75CalibrationDebugEnabled(
    search,
    window.localStorage.getItem(HW75_CALIBRATION_DEBUG_KEY),
  );
  window.localStorage.setItem(HW75_CALIBRATION_DEBUG_KEY, enabled ? '1' : '0');
  return enabled;
}

export function getHW75LedDiagramPosition(
  led: HW75LedPosition,
  displayWidth: number,
  keyUnitWidth: number,
): {x: number; y: number} {
  const region = getHW75LedRegion(led);
  return {
    x:
      (led.x / LED_COORDINATE_WIDTH) * displayWidth +
      (region === 'right' ? keyUnitWidth : 0),
    y:
      region === 'bottom'
        ? led.y * BOTTOM_LED_Y_SCALE - BOTTOM_LED_Y_OFFSET
        : led.y + KEYBOARD_Y_OFFSET,
  };
}

type MappingAPI = Pick<
  KeyboardAPI,
  'getCustomMenuValue' | 'setCustomMenuValue' | 'commitCustomMenu'
>;

function hasControlId(
  node: VIAMenu | VIASubmenu | VIASubmenuSlice | VIAItem | VIAItemSlice,
  id: string,
): boolean {
  if ('type' in node) {
    return node.content[0] === id;
  }
  return (
    typeof node.content !== 'string' &&
    node.content.some((child) => hasControlId(child, id))
  );
}

export function supportsHW75Mapping(
  menu: VIAMenu,
  device: Pick<ConnectedDevice, 'vendorId' | 'productId' | 'protocol'> | null,
  firmwareVersion: number | undefined,
) {
  return (
    device?.vendorId === 0x1337 &&
    device.productId === 0x0113 &&
    device.protocol >= 11 &&
    firmwareVersion === 8 &&
    menu.label === 'Diagnose' &&
    hasControlId(menu, 'id_hw75_rgb_gain_red')
  );
}

export async function readHW75LedLayout(
  api: Pick<MappingAPI, 'getCustomMenuValue'>,
): Promise<HW75LedPosition[]> {
  const positions: HW75LedPosition[] = [];
  for (let start = 0; start < LED_COUNT; start += LAYOUT_CHUNK_LEDS) {
    const reply = await api.getCustomMenuValue([0, LAYOUT_ID, start]);
    if (
      reply.length < LAYOUT_VERSION_OFFSET + 1 ||
      reply[0] !== start ||
      reply[LAYOUT_VERSION_OFFSET] !== LAYOUT_VERSION ||
      reply.some((byte) => !Number.isInteger(byte) || byte < 0 || byte > 255)
    ) {
      throw new Error('Invalid HW75 LED layout response. Check firmware v8.');
    }
    const count = Math.min(LAYOUT_CHUNK_LEDS, LED_COUNT - start);
    for (let i = 0; i < count; i++) {
      const offset = 1 + i * LAYOUT_BYTES_PER_LED;
      const [x, y, matrixCode, flags] = reply.slice(
        offset,
        offset + LAYOUT_BYTES_PER_LED,
      );
      if (
        x > 224 ||
        y > 64 ||
        (matrixCode !== 255 && matrixCode >= MATRIX_CELLS)
      ) {
        throw new Error(`Invalid HW75 LED position slot ${start + i}.`);
      }
      positions.push({
        slot: start + i,
        x,
        y,
        matrixCode: matrixCode === 255 ? null : matrixCode,
        flags,
      });
    }
  }
  return positions;
}

export function getHW75LedRegion(led: HW75LedPosition): HW75LedRegion {
  if (led.matrixCode !== null) return 'top';
  if (led.slot >= 82 && led.slot <= 84 && (led.flags & 8) !== 0) {
    return 'right';
  }
  if (led.slot >= 85 && led.slot <= 100 && (led.flags & 2) !== 0) {
    return 'bottom';
  }
  return 'unclassified';
}

export function isValidHW75LedCalibration(
  slotToLedIndex: readonly number[],
): boolean {
  if (slotToLedIndex.length !== LED_COUNT) return false;
  const seen = new Set<number>();
  for (const ledIndex of slotToLedIndex) {
    if (
      !Number.isInteger(ledIndex) ||
      ledIndex < 0 ||
      ledIndex >= LED_COUNT ||
      seen.has(ledIndex)
    ) {
      return false;
    }
    seen.add(ledIndex);
  }
  return true;
}

export function remapHW75LedIndex(
  slotToLedIndex: readonly number[],
  slot: number,
  ledIndex: number,
): number[] {
  if (!isValidHW75LedCalibration(slotToLedIndex)) {
    throw new Error('Invalid HW75 LED calibration.');
  }
  if (!Number.isInteger(slot) || slot < 0 || slot >= LED_COUNT) {
    throw new Error('Invalid HW75 LED position slot.');
  }
  if (!Number.isInteger(ledIndex) || ledIndex < 0 || ledIndex >= LED_COUNT) {
    throw new Error('Invalid HW75 LED index.');
  }
  const remapped = [...slotToLedIndex];
  const otherSlot = remapped.indexOf(ledIndex);
  const previousLedIndex = remapped[slot];
  remapped[slot] = ledIndex;
  remapped[otherSlot] = previousLedIndex;
  return remapped;
}

export async function readHW75LedCalibration(
  api: Pick<MappingAPI, 'getCustomMenuValue'>,
): Promise<number[]> {
  const slotToLedIndex = new Array<number>(LED_COUNT);
  for (let start = 0; start < LED_COUNT; start += CALIBRATION_CHUNK_LEDS) {
    const reply = await api.getCustomMenuValue([0, CALIBRATION_ID, start]);
    if (
      reply.length !== CALIBRATION_CHUNK_BYTES ||
      reply[0] !== start ||
      reply[CALIBRATION_VERSION_OFFSET] !== CALIBRATION_VERSION ||
      reply.some((byte) => !Number.isInteger(byte) || byte < 0 || byte > 255)
    ) {
      throw new Error(
        'Invalid HW75 LED calibration response. Check firmware v8.',
      );
    }
    const count = Math.min(CALIBRATION_CHUNK_LEDS, LED_COUNT - start);
    for (let i = 0; i < count; i++) {
      slotToLedIndex[start + i] = reply[i + 1];
    }
  }
  if (!isValidHW75LedCalibration(slotToLedIndex)) {
    throw new Error(
      'The HW75 LED calibration is not a complete index mapping.',
    );
  }
  return slotToLedIndex;
}

export class HW75LedMap {
  private constructor(
    private readonly api: MappingAPI,
    readonly zones: readonly number[],
    readonly slotToLedIndex: readonly number[],
  ) {}

  static async load(api: MappingAPI): Promise<HW75LedMap> {
    // KeyboardAPI strips the command and channel, but not the value ID.
    const [reply, slotToLedIndex] = await Promise.all([
      api.getCustomMenuValue([0, MAP_ID]),
      readHW75LedCalibration(api),
    ]);
    if (
      reply.length !== 1 + MAP_BYTES + SIGNATURE.length ||
      reply[0] !== MAP_ID ||
      !SIGNATURE.every((byte, i) => reply[1 + MAP_BYTES + i] === byte) ||
      Array.from(reply).some((b) => !Number.isInteger(b) || b < 0 || b > 255)
    ) {
      throw new Error('Invalid HW75 LED mapping response. Check firmware v8.');
    }
    const zones = Array.from(
      {length: LED_COUNT},
      (_, i) => (reply[1 + (i >> 2)] >> (2 * (i % 4))) & 3,
    );
    return new HW75LedMap(api, zones, slotToLedIndex);
  }

  async identify(ledIndex: number | null) {
    if (
      ledIndex !== null &&
      (!Number.isInteger(ledIndex) || ledIndex < 0 || ledIndex >= LED_COUNT)
    ) {
      throw new Error('Invalid HW75 LED index.');
    }
    await this.api.setCustomMenuValue(0, IDENTIFY_ID, ledIndex ?? 255);
  }

  async save(zones: readonly number[]): Promise<HW75LedMap> {
    if (zones.length !== LED_COUNT) throw new Error('Expected 104 LEDs.');
    const bytes = new Array<number>(MAP_BYTES).fill(0);
    for (const [i, zone] of zones.entries()) {
      if (!Number.isInteger(zone) || zone < 0 || zone > 3) {
        throw new Error(`Invalid zone for LED ${i}.`);
      }
      bytes[i >> 2] |= zone << (2 * (i % 4));
    }
    await this.api.setCustomMenuValue(0, MAP_ID, ...bytes, ...SIGNATURE);
    await this.api.commitCustomMenu(0);
    const verified = await HW75LedMap.load(this.api);
    if (zones.some((zone, i) => zone !== verified.zones[i])) {
      throw new Error('The LED mapping read back from the keyboard differs.');
    }
    return verified;
  }

  async saveCalibration(
    slotToLedIndex: readonly number[],
  ): Promise<HW75LedMap> {
    if (!isValidHW75LedCalibration(slotToLedIndex)) {
      throw new Error('Invalid HW75 LED calibration.');
    }
    for (let start = 0; start < LED_COUNT; start += CALIBRATION_CHUNK_LEDS) {
      const count = Math.min(CALIBRATION_CHUNK_LEDS, LED_COUNT - start);
      const values = Array<number>(CALIBRATION_CHUNK_LEDS).fill(255);
      for (let i = 0; i < count; i++) {
        values[i] = slotToLedIndex[start + i];
      }
      await this.api.setCustomMenuValue(
        0,
        CALIBRATION_ID,
        start,
        ...values,
        CALIBRATION_VERSION,
      );
    }
    await this.api.setCustomMenuValue(0, CALIBRATION_COMMIT_ID, 1);
    const verified = await readHW75LedCalibration(this.api);
    if (slotToLedIndex.some((ledIndex, slot) => ledIndex !== verified[slot])) {
      throw new Error('The LED calibration read back from the keyboard differs.');
    }
    return new HW75LedMap(this.api, this.zones, verified);
  }
}
