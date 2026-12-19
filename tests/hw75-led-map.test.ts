import {expect, test} from 'bun:test';
import type {VIAMenu} from '@the-via/reader';
import {
  getHW75LedDiagramPosition,
  getHW75LedRegion,
  HW75LedMap,
  isHW75CalibrationDebugEnabled,
  isValidHW75LedCalibration,
  readHW75LedLayout,
  remapHW75LedIndex,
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
  reply = [20, ...Array(26).fill(0), 0x75, 8, 104],
  getLayoutReply = makeLayoutReply,
  initialCalibration = Array.from({length: 104}, (_, index) => index),
) {
  const calls: (string | number)[][] = [];
  const state = {
    calibration: [...initialCalibration],
    stagedCalibration: [...initialCalibration],
  };
  return {
    calls,
    reply,
    state,
    async getCustomMenuValue(command: number[]) {
      calls.push(['GET', ...command]);
      if (command[1] === 22) return getLayoutReply(command[2]);
      if (command[1] === 23) {
        const start = command[2];
        const values = Array<number>(27).fill(255);
        for (let i = 0; i < Math.min(27, 104 - start); i++) {
          values[i] = state.calibration[start + i];
        }
        return [start, ...values, 1];
      }
      return reply;
    },
    async setCustomMenuValue(...bytes: number[]) {
      calls.push(['SET', ...bytes]);
      if (bytes[1] === 23) {
        const start = bytes[2];
        for (let i = 0; i < Math.min(27, 104 - start); i++) {
          state.stagedCalibration[start + i] = bytes[i + 3];
        }
      } else if (bytes[1] === 24 && bytes[2] === 1) {
        state.calibration = [...state.stagedCalibration];
      }
    },
    async commitCustomMenu(channel: number) {
      calls.push(['SAVE', channel]);
    },
  };
}

test('keeps the calibration page behind an opt-in debug flag', () => {
  expect(isHW75CalibrationDebugEnabled('', null)).toBe(false);
  expect(isHW75CalibrationDebugEnabled('', '0')).toBe(false);
  expect(isHW75CalibrationDebugEnabled('', '1')).toBe(true);
  expect(
    isHW75CalibrationDebugEnabled('?hw75_calibration_debug=1', '0'),
  ).toBe(true);
  expect(
    isHW75CalibrationDebugEnabled('?hw75_calibration_debug=0', '1'),
  ).toBe(false);
  expect(isHW75CalibrationDebugEnabled('?other=1', '1')).toBe(true);
});

test('requires the marked Diagnose menu and connected HW75 firmware v8', () => {
  const menu: VIAMenu = {
    label: 'Diagnose',
    icon: 'wrench-icon',
    content: [
      {
        label: 'White Balance',
        content: [
          {
            label: 'Red gain (relative)',
            type: 'range',
            options: [0, 255],
            content: ['id_hw75_rgb_gain_red', 0, 1],
          },
        ],
      },
    ],
  };
  const lightingMenu: VIAMenu = {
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
  expect(supportsHW75Mapping(menu, device, 8)).toBe(true);
  expect(supportsHW75Mapping(lightingMenu, device, 8)).toBe(false);
  for (const version of [undefined, 0, 3, 4, 5, 6, 7, 9]) {
    expect(supportsHW75Mapping(menu, device, version)).toBe(false);
  }
  for (const other of [{vendorId: 0}, {productId: 0}, {protocol: 9}]) {
    expect(supportsHW75Mapping(menu, {...device, ...other}, 8)).toBe(false);
  }
  expect(supportsHW75Mapping({...menu, content: []}, device, 8)).toBe(false);
  expect(supportsHW75Mapping({...menu, label: 'Other'}, device, 8)).toBe(false);
});

test('reads index, matrix, flag and relative-position data in HID-sized chunks', async () => {
  const api = keyboard();
  const positions = await readHW75LedLayout(api);
  expect(positions).toHaveLength(104);
  expect(positions[0]).toEqual({
    slot: 0,
    x: 0,
    y: 0,
    matrixCode: 0,
    flags: 4,
  });
  expect(positions[82]).toEqual({
    slot: 82,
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
  ).toEqual({top: 82, bottom: 16, right: 3, unclassified: 3});
  expect(api.calls.filter((call) => call[0] === 'GET')).toEqual(
    Array.from({length: 18}, (_, i) => ['GET', 0, 22, i * 6]),
  );
});

test('positions LED markers by firmware coordinates, not matrix positions', () => {
  const led = {slot: 0, x: 112, y: 5, matrixCode: 13, flags: 4};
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
      {slot: 85, x: 0, y: 8, matrixCode: null, flags: 2},
      214.5,
      13,
    ),
  ).toEqual({x: 0, y: 8});
  expect(
    getHW75LedDiagramPosition(
      {slot: 82, x: 224, y: 48, matrixCode: null, flags: 8},
      214.5,
      13,
    ),
  ).toEqual({x: 227.5, y: 62});
  const led86 = {slot: 100, x: 213, y: 0, matrixCode: null, flags: 2};
  expect(getHW75LedRegion(led86)).toBe('bottom');
  expect(getHW75LedDiagramPosition(led86, 224, 13)).toEqual({
    x: 213,
    y: -8,
  });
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
    expect(api.calls.some((call) => call[0] === 'SET')).toBe(false);
  }
});

test('calibration remaps a physical slot and swaps duplicate assignments', () => {
  const identity = Array.from({length: 104}, (_, index) => index);
  const calibrated = remapHW75LedIndex(identity, 99, 100);
  expect(calibrated[99]).toBe(100);
  expect(calibrated[100]).toBe(99);
  expect(isValidHW75LedCalibration(calibrated)).toBe(true);
  expect(isValidHW75LedCalibration(calibrated.with(100, 100))).toBe(false);
  expect(() => remapHW75LedIndex(identity, 104, 0)).toThrow('position');
});

test('loads, saves and verifies the position-to-index calibration', async () => {
  const api = keyboard();
  const map = await HW75LedMap.load(api);
  const calibration = remapHW75LedIndex(map.slotToLedIndex, 99, 100);
  const saved = await map.saveCalibration(calibration);
  expect(saved.slotToLedIndex).toEqual(calibration);
  expect(api.state.calibration).toEqual(calibration);
  expect(
    api.calls
      .filter((call) => call[0] === 'SET' && call[2] === 23)
      .map((call) => call[3]),
  ).toEqual([0, 27, 54, 81]);
  expect(
    api.calls.filter((call) => call[0] === 'SET' && call[2] === 24),
  ).toEqual([['SET', 0, 24, 1]]);
});

test('rejects incomplete or duplicate calibrations before writing', async () => {
  const api = keyboard();
  const map = await HW75LedMap.load(api);
  const duplicate = map.slotToLedIndex.with(103, 102);
  expect(isValidHW75LedCalibration(duplicate)).toBe(false);
  await expect(map.saveCalibration(duplicate)).rejects.toThrow('calibration');
  expect(api.calls.some((call) => call[0] === 'SET')).toBe(false);

  const invalidKeyboard = keyboard(
    undefined,
    makeLayoutReply,
    map.slotToLedIndex.with(103, 102),
  );
  await expect(HW75LedMap.load(invalidKeyboard)).rejects.toThrow('complete index');
});

test('identify addresses actual LED indices and never commits', async () => {
  const api = keyboard();
  const map = await HW75LedMap.load(api);
  for (const index of [-1, 0.5, 104]) {
    await expect(map.identify(index)).rejects.toThrow('index');
  }
  await map.identify(0);
  await map.identify(103);
  await map.identify(null);
  expect(api.calls.filter((call) => call[0] === 'SET')).toEqual([
    ['SET', 0, 21, 0],
    ['SET', 0, 21, 103],
    ['SET', 0, 21, 255],
  ]);
});

test('saves all 104 LED zones low bits first and verifies readback', async () => {
  const api = keyboard();
  const map = await HW75LedMap.load(api);
  expect(map.zones).toEqual(Array(104).fill(0));
  const zones = [0, 1, 2, 3, ...Array(96).fill(0), 3, 2, 1, 2];
  api.reply[1] = 0xe4;
  api.reply[26] = 0x9b;
  expect((await map.save(zones)).zones).toEqual(zones);
  expect(
    api.calls.filter((call) => call[0] === 'SET' && call[2] === 20),
  ).toEqual([['SET', 0, ...api.reply]]);
  expect(api.calls.filter((call) => call[0] === 'SAVE')).toEqual([['SAVE', 0]]);
  expect(
    api.calls.filter((call) => call[0] === 'GET' && call[2] === 20),
  ).toHaveLength(2);
});

test('does not commit after a failed SET', async () => {
  const api = keyboard();
  const map = await HW75LedMap.load(api);
  api.setCustomMenuValue = async () => {
    throw new Error('Disconnected');
  };
  await expect(map.save(map.zones.with(0, 1))).rejects.toThrow('Disconnected');
  expect(api.calls.some((call) => call[0] === 'SAVE')).toBe(false);
});

test('rejects invalid zone edits and unverified saves', async () => {
  const api = keyboard();
  const map = await HW75LedMap.load(api);
  await expect(map.save(map.zones.slice(1))).rejects.toThrow('104');
  await expect(map.save(map.zones.with(1, 4))).rejects.toThrow('zone');
  expect(api.calls.some((call) => call[0] === 'SET')).toBe(false);
  await expect(map.save(map.zones.with(103, 3))).rejects.toThrow('differs');
  api.reply[29] = 0;
  await expect(map.save(map.zones)).rejects.toThrow('Invalid HW75');
});
