import {expect, test} from 'bun:test';
import type {VIAMenu} from '@the-via/reader';
import {
  getHW75LedDiagramPosition,
  getHW75LedRegion,
  HW75LedMap,
  readHW75LedLayout,
  supportsHW75Mapping,
} from '../src/components/panes/configure-panes/custom/hw75-led-map';

const layout = Array.from({length: 104}, (_, index) => ({
  x: index,
  y: index % 65,
  matrixCode: index < 82 ? index : 255,
  flags: index < 82 ? 4 : index < 85 ? 8 : 2,
}));

function makeLayoutReply(start: number) {
  const reply = new Array<number>(29).fill(0);
  reply[0] = start;
  for (let i = 0; i < Math.min(6, layout.length - start); i++) {
    const position = layout[start + i];
    const offset = 1 + i * 4;
    reply[offset] = position.x;
    reply[offset + 1] = position.y;
    reply[offset + 2] = position.matrixCode;
    reply[offset + 3] = position.flags;
  }
  reply[25] = 1;
  return reply;
}

function keyboard(
  reply = [20, ...Array(26).fill(0), 0x75, 6, 104],
  getLayoutReply = makeLayoutReply,
) {
  const calls: (string | number)[][] = [];
  return {
    calls,
    reply,
    async getCustomMenuValue(command: number[]) {
      calls.push(['GET', ...command]);
      return command[1] === 22 ? getLayoutReply(command[2]) : reply;
    },
    async setCustomMenuValue(...bytes: number[]) {
      calls.push(['SET', ...bytes]);
    },
    async commitCustomMenu(channel: number) {
      calls.push(['SAVE', channel]);
    },
  };
}

test('requires the marked Lighting menu and connected HW75 firmware v6', () => {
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
  expect(supportsHW75Mapping(menu, device, 6)).toBe(true);
  for (const version of [undefined, 3, 4, 5]) {
    expect(supportsHW75Mapping(menu, device, version)).toBe(false);
  }
  for (const other of [{vendorId: 0}, {productId: 0}, {protocol: 9}]) {
    expect(supportsHW75Mapping(menu, {...device, ...other}, 6)).toBe(false);
  }
  expect(supportsHW75Mapping({...menu, content: []}, device, 6)).toBe(false);
  expect(supportsHW75Mapping({...menu, label: 'Other'}, device, 6)).toBe(false);
});

test('reads index, matrix, flag and relative-position data in HID-sized chunks', async () => {
  const api = keyboard();
  const positions = await readHW75LedLayout(api);
  expect(positions).toHaveLength(104);
  expect(positions[0]).toEqual({
    index: 0,
    x: 0,
    y: 0,
    matrixCode: 0,
    flags: 4,
  });
  expect(positions[82]).toEqual({
    index: 82,
    x: 82,
    y: 17,
    matrixCode: null,
    flags: 8,
  });
  expect(
    positions.reduce(
      (counts, position) => {
        counts[getHW75LedRegion(position)]++;
        return counts;
      },
      {top: 0, bottom: 0, right: 0, unclassified: 0},
    ),
  ).toEqual({top: 82, bottom: 15, right: 3, unclassified: 4});
  expect(api.calls.filter((call) => call[0] === 'GET')).toEqual(
    Array.from({length: 18}, (_, i) => ['GET', 0, 22, i * 6]),
  );
});

test('positions LED markers by firmware coordinates, not matrix positions', () => {
  const led = {index: 0, x: 112, y: 5, matrixCode: 13, flags: 4};
  const position = getHW75LedDiagramPosition(led, 214.5, 13);
  expect(position).toEqual({x: 107.25, y: 19});
  expect(
    getHW75LedDiagramPosition({...led, matrixCode: 32}, 214.5, 13),
  ).toEqual(position);
  expect(
    getHW75LedDiagramPosition({...led, x: 56, y: 24}, 214.5, 13),
  ).toEqual({x: 53.625, y: 38});
});

test('positions bottom and right strip LEDs from firmware coordinates', () => {
  expect(
    getHW75LedDiagramPosition(
      {index: 85, x: 0, y: 8, matrixCode: null, flags: 2},
      214.5,
      13,
    ),
  ).toEqual({x: 0, y: 8});
  expect(
    getHW75LedDiagramPosition(
      {index: 82, x: 224, y: 48, matrixCode: null, flags: 8},
      214.5,
      13,
    ),
  ).toEqual({x: 227.5, y: 62});
});

test('rejects an invalid coordinate or layout version', async () => {
  const badCoordinate = keyboard(undefined, (start) =>
    makeLayoutReply(start).with(1, 225),
  );
  await expect(readHW75LedLayout(badCoordinate)).rejects.toThrow('position');

  const badVersion = keyboard(undefined, (start) =>
    makeLayoutReply(start).with(25, 2),
  );
  await expect(readHW75LedLayout(badVersion)).rejects.toThrow('layout response');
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
