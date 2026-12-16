import {expect, test} from 'bun:test';
import type {VIAMenu} from '@the-via/reader';
import {
  HW75LedMap,
  supportsHW75Mapping,
} from '../src/components/panes/configure-panes/custom/hw75-led-map';

function keyboard(reply = [20, ...Array(26).fill(0), 0x75, 4, 104]) {
  const calls: (string | number)[][] = [];
  return {
    calls,
    reply,
    async getCustomMenuValue(command: number[]) {
      calls.push(['GET', ...command]);
      return reply;
    },
    async setCustomMenuValue(...bytes: number[]) {
      calls.push(['SET', ...bytes]);
    },
    async commitCustomMenu(channel: number) {
      calls.push(['SAVE', channel]);
    },
  };
}

test('requires the marked Lighting menu and connected HW75 firmware v4', () => {
  const menu: VIAMenu = {
    label: 'Lighting',
    content: [
      {
        label: 'Top',
        content: [
          {label: 'Mode', type: 'toggle', content: ['id_hw75_top_mode', 0, 7]},
        ],
      },
    ],
  };
  const device = {vendorId: 0x1337, productId: 0x0113, protocol: 11};
  expect(supportsHW75Mapping(menu, device, 4)).toBe(true);
  for (const version of [undefined, 3, 5]) {
    expect(supportsHW75Mapping(menu, device, version)).toBe(false);
  }
  for (const other of [{vendorId: 0}, {productId: 0}, {protocol: 9}]) {
    expect(supportsHW75Mapping(menu, {...device, ...other}, 4)).toBe(false);
  }
  expect(supportsHW75Mapping({...menu, content: []}, device, 4)).toBe(false);
  expect(supportsHW75Mapping({...menu, label: 'Other'}, device, 4)).toBe(false);
});

test('bad length, ID, data or signature never permits writes', async () => {
  const {reply} = keyboard();
  for (const invalid of [
    reply.slice(1),
    [...reply, 0],
    reply.with(0, 21),
    reply.with(1, 256),
    reply.with(-3, 0),
    reply.with(-2, 3),
    reply.with(-1, 101),
  ]) {
    const api = keyboard(invalid);
    await expect(HW75LedMap.load(api)).rejects.toThrow('Invalid HW75');
    expect(api.calls).toEqual([['GET', 0, 20]]);
  }
});

test('identify is temporary, bounds checked and never committed', async () => {
  const api = keyboard();
  const map = await HW75LedMap.load(api);
  for (const index of [-1, 0.5, 104]) {
    await expect(map.identify(index)).rejects.toThrow('index');
  }
  await map.identify(0);
  await map.identify(103);
  await map.identify(null);
  expect(api.calls).toEqual([
    ['GET', 0, 20],
    ['SET', 0, 21, 0],
    ['SET', 0, 21, 103],
    ['SET', 0, 21, 255],
  ]);
});

test('saves all 104 LEDs low bits first, commits once and checks readback', async () => {
  const api = keyboard();
  const map = await HW75LedMap.load(api);
  expect(map.zones).toEqual(Array(104).fill(0));
  const zones = [0, 1, 2, 3, ...Array(96).fill(0), 3, 2, 1, 2];
  api.reply[1] = 0xe4;
  api.reply[26] = 0x9b;
  expect((await map.save(zones)).zones).toEqual(zones);
  expect(api.calls).toEqual([
    ['GET', 0, 20],
    ['SET', 0, ...api.reply],
    ['SAVE', 0],
    ['GET', 0, 20],
  ]);
});

test('does not commit after a failed SET', async () => {
  const api = keyboard();
  const map = await HW75LedMap.load(api);
  api.setCustomMenuValue = async () => {
    throw new Error('Disconnected');
  };
  await expect(map.save(map.zones.with(0, 1))).rejects.toThrow('Disconnected');
  expect(api.calls).toEqual([['GET', 0, 20]]);
});

test('rejects incomplete or invalid edits and unverified saves', async () => {
  const api = keyboard();
  const map = await HW75LedMap.load(api);
  await expect(map.save(map.zones.slice(1))).rejects.toThrow('104');
  await expect(map.save(map.zones.with(1, 4))).rejects.toThrow('zone');
  expect(api.calls).toEqual([['GET', 0, 20]]);
  await expect(map.save(map.zones.with(103, 3))).rejects.toThrow('differs');
  api.reply[29] = 0;
  await expect(map.save(map.zones)).rejects.toThrow('Invalid HW75');
});
