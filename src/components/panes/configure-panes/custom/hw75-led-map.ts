import type {
  VIAItem,
  VIAItemSlice,
  VIAKey,
  VIAMenu,
  VIASubmenu,
  VIASubmenuSlice,
} from '@the-via/reader';
import type {ConnectedDevice} from 'src/types/types';
import type {KeyboardAPI} from 'src/utils/keyboard-api';

export const HW75_LED_COUNT = 104;
const LED_COUNT = HW75_LED_COUNT;
const MAP_BYTES = Math.ceil(LED_COUNT / 4);
const SIGNATURE = [0x75, 6, LED_COUNT];
const MAP_ID = 20;
const IDENTIFY_ID = 21;
const LAYOUT_ID = 22;
const LAYOUT_CHUNK_LEDS = 6;
const LAYOUT_BYTES_PER_LED = 4;
const LAYOUT_VERSION = 1;
const LAYOUT_VERSION_OFFSET = 1 + LAYOUT_CHUNK_LEDS * LAYOUT_BYTES_PER_LED;
const MATRIX_COLUMNS = 16;
const MATRIX_CELLS = 6 * MATRIX_COLUMNS;

export type HW75LedPosition = {
  index: number;
  x: number;
  y: number;
  matrixCode: number | null;
  flags: number;
};

export type HW75LedRegion = 'top' | 'bottom' | 'right' | 'unclassified';
export type HW75VIAKeyPosition = Pick<
  VIAKey,
  'row' | 'col' | 'x' | 'y' | 'w' | 'h'
>;

export function getHW75LedKeyCenter(
  led: HW75LedPosition,
  keyLayout: readonly HW75VIAKeyPosition[],
  matrixColumns: number,
): {x: number; y: number} | undefined {
  if (led.matrixCode === null) return undefined;
  const row = Math.floor(led.matrixCode / matrixColumns);
  const col = led.matrixCode % matrixColumns;
  const key = keyLayout.find(
    (position) => position.row === row && position.col === col,
  );
  return key
    ? {x: key.x + key.w / 2, y: key.y + key.h / 2}
    : undefined;
}

type MappingAPI = Pick<
  KeyboardAPI,
  'getCustomMenuValue' | 'setCustomMenuValue' | 'commitCustomMenu'
>;

function hasTopMode(
  node: VIAMenu | VIASubmenu | VIASubmenuSlice | VIAItem | VIAItemSlice,
): boolean {
  if ('type' in node) {
    return node.content[0] === 'id_hw75_top_mode' && node.content[1] === 0;
  }
  return typeof node.content !== 'string' && node.content.some(hasTopMode);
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
    firmwareVersion === 6 &&
    menu.label === 'Lighting' &&
    hasTopMode(menu)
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
      throw new Error('Invalid HW75 LED layout response. Check firmware v6.');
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
        throw new Error(`Invalid HW75 LED position for LED ${start + i}.`);
      }
      positions.push({
        index: start + i,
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
  if (led.index >= 82 && led.index <= 84 && (led.flags & 8) !== 0) {
    return 'right';
  }
  if (led.index >= 85 && led.index <= 99 && (led.flags & 2) !== 0) {
    return 'bottom';
  }
  return 'unclassified';
}

export class HW75LedMap {
  private constructor(
    private readonly api: MappingAPI,
    readonly zones: readonly number[],
  ) {}

  static async load(api: MappingAPI): Promise<HW75LedMap> {
    // KeyboardAPI strips the command and channel, but not the value ID.
    const reply = await api.getCustomMenuValue([0, MAP_ID]);
    if (
      reply.length !== 1 + MAP_BYTES + SIGNATURE.length ||
      reply[0] !== MAP_ID ||
      !SIGNATURE.every((byte, i) => reply[1 + MAP_BYTES + i] === byte) ||
      Array.from(reply).some((b) => !Number.isInteger(b) || b < 0 || b > 255)
    ) {
      throw new Error('Invalid HW75 LED mapping response. Check firmware v6.');
    }
    const zones = Array.from(
      {length: LED_COUNT},
      (_, i) => (reply[1 + (i >> 2)] >> (2 * (i % 4))) & 3,
    );
    return new HW75LedMap(api, zones);
  }

  async identify(index: number | null) {
    if (
      index !== null &&
      (!Number.isInteger(index) || index < 0 || index >= LED_COUNT)
    ) {
      throw new Error('Invalid HW75 LED index.');
    }
    await this.api.setCustomMenuValue(0, IDENTIFY_ID, index ?? 255);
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
}
