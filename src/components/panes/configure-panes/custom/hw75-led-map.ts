import type {
  VIAItem,
  VIAItemSlice,
  VIAMenu,
  VIASubmenu,
  VIASubmenuSlice,
} from '@the-via/reader';
import type {ConnectedDevice} from 'src/types/types';
import type {KeyboardAPI} from 'src/utils/keyboard-api';

const LED_COUNT = 104;
const MAP_BYTES = LED_COUNT / 4;
const SIGNATURE = [0x75, 4, LED_COUNT];
const MAP_ID = 20;
const IDENTIFY_ID = 21;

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
    firmwareVersion === 4 &&
    menu.label === 'Lighting' &&
    hasTopMode(menu)
  );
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
      throw new Error('Invalid HW75 LED mapping response. Check firmware v4.');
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
