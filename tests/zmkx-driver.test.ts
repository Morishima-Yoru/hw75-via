import {expect, test} from 'bun:test';
import {createDynamicDriver, type Exchange} from '../src/utils/zmkx-driver';
import {zmkxCodec} from '../src/utils/zmkx-protocol';

function pbVarint(value: number) {
  const bytes: number[] = [];
  while (value >= 128) {
    bytes.push((value % 128) | 0x80);
    value = Math.floor(value / 128);
  }
  bytes.push(value);
  return bytes;
}

function pbUint(field: number, value: number) {
  return [...pbVarint(field * 8), ...pbVarint(value)];
}

function pbBool(field: number, value: boolean) {
  return pbUint(field, value ? 1 : 0);
}

function pbBytes(field: number, value: Uint8Array) {
  const bytes = Array.from(value);
  return [...pbVarint(field * 8 + 2), ...pbVarint(bytes.length), ...bytes];
}

function pbText(field: number, value: string) {
  return pbBytes(field, new TextEncoder().encode(value));
}

function replyMessage(action: number, tag: number, fields: number[]) {
  return Uint8Array.from([...pbUint(1, action), ...pbBytes(tag, fields)]);
}

function versionReply(featureIds: number[]) {
  return replyMessage(1, 3, [
    ...pbText(1, 'Z'),
    ...pbText(2, 'M'),
    ...pbText(3, 'A'),
    ...pbBytes(
      4,
      featureIds.flatMap((id) => pbBool(id, true)),
    ),
  ]);
}

function scriptedExchange(replies: Uint8Array[]) {
  const requests: Uint8Array[] = [];
  const timeouts: number[] = [];
  const exchange: Exchange = async (request, decode, timeoutMs) => {
    requests.push(request);
    timeouts.push(timeoutMs);
    return decode(replies.shift()!);
  };
  return {exchange, requests, timeouts};
}

test('driver probes version and dispatches domain methods through exchange', async () => {
  const rgbState = replyMessage(6, 6, [
    ...pbBool(1, true),
    ...pbBytes(2, [...pbUint(1, 123), ...pbUint(2, 45), ...pbUint(3, 67)]),
    ...pbUint(3, 2),
  ]);
  const screenConfig = replyMessage(13, 11, [
    ...pbUint(1, 500),
    ...pbUint(2, 400),
    ...pbUint(3, 5),
    ...pbUint(4, 1),
  ]);
  const scripted = scriptedExchange([
    versionReply([1, 10]),
    rgbState,
    screenConfig,
  ]);
  const device = {
    productName: 'In-memory HW-75 Dynamic',
    vendorId: 0x1d50,
    productId: 0x615e,
  };

  const driver = await createDynamicDriver({
    device,
    exchange: scripted.exchange,
  });

  expect(driver.device).toEqual(device);
  expect(driver.version).toEqual({zephyr: 'Z', zmk: 'M', app: 'A'});
  expect([...driver.features]).toEqual(['rgb', 'screen']);
  expect([...driver.rawFeatures]).toEqual([1, 10]);
  expect(driver.supports('rgb')).toBe(true);
  expect(driver.supports('knob')).toBe(false);

  expect(await driver.rgb.getState()).toEqual({
    on: true,
    color: {h: 123, s: 45, b: 67},
    effect: 2,
  });
  expect(await driver.screen.getConfig()).toEqual({
    longPressMs: 500,
    heatHalfLifeMs: 400,
    wpmWindowS: 5,
    page: 1,
    pageOrder: [0, 1, 2],
    pageDisabled: [],
  });
  expect(scripted.requests.map((request) => Array.from(request))).toEqual([
    Array.from(zmkxCodec.device.request),
    Array.from(zmkxCodec.rgb.getStateRequest()),
    Array.from(zmkxCodec.screen.getConfigRequest()),
  ]);
  expect(scripted.timeouts).toEqual([5000, 5000, 5000]);
});

test('driver rejects unsupported features before touching exchange', async () => {
  const scripted = scriptedExchange([versionReply([])]);
  const driver = await createDynamicDriver({
    device: {vendorId: 1, productId: 2},
    exchange: scripted.exchange,
  });

  expect([...driver.features]).toEqual([]);
  await expect(driver.motor.getState()).rejects.toThrow(
    'does not support knob motor telemetry',
  );
  await expect(
    driver.knob.updatePref({layerId: 0, active: true}),
  ).rejects.toThrow('does not support knob preferences');
  await expect(driver.rgb.getState()).rejects.toThrow(
    'does not support RGB state',
  );
  await expect(driver.screen.setConfig({page: 1})).rejects.toThrow(
    'does not support screen settings',
  );
  await expect(driver.upload(new Uint8Array(4736))).rejects.toThrow(
    'does not support E-Ink upload',
  );
  expect(scripted.requests).toHaveLength(1);
});
