import {expect, test} from 'bun:test';
import {DynamicFailure} from '../src/utils/dynamic-failure';
import {createDynamicDriver, type Exchange} from '../src/utils/zmkx-driver';
import {zmkxCodec} from '../src/utils/zmkx-protocol';
import {pbBool, pbBytes, pbText, pbUint, replyBody} from './zmkx-test-helpers';

function versionReply(featureIds: number[]) {
  return Uint8Array.from(
    replyBody(1, 3, [
      ...pbText(1, 'Z'),
      ...pbText(2, 'M'),
      ...pbText(3, 'A'),
      ...pbBytes(
        4,
        featureIds.flatMap((id) => pbBool(id, true)),
      ),
    ]),
  );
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
  const rgbState = Uint8Array.from(
    replyBody(6, 6, [
      ...pbBool(1, true),
      ...pbBytes(2, [...pbUint(1, 123), ...pbUint(2, 45), ...pbUint(3, 67)]),
      ...pbUint(3, 2),
    ]),
  );
  const screenConfig = Uint8Array.from(
    replyBody(13, 11, [
      ...pbUint(1, 500),
      ...pbUint(2, 400),
      ...pbUint(3, 5),
      ...pbUint(4, 1),
    ]),
  );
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
    'does not support Knob',
  );
  await expect(
    driver.knob.updatePref({layerId: 0, active: true}),
  ).rejects.toThrow('does not support Knob preferences');
  await expect(driver.rgb.getState()).rejects.toThrow('does not support RGB');
  await expect(driver.screen.setConfig({page: 1})).rejects.toThrow(
    'does not support Screen',
  );
  await expect(driver.upload(new Uint8Array(4736))).rejects.toThrow(
    'does not support E-Ink',
  );
  expect(scripted.requests).toHaveLength(1);

  const error = await driver.motor.getState().catch((caught) => caught);
  expect(error).toBeInstanceOf(DynamicFailure);
  expect((error as DynamicFailure).code).toBe('unsupportedFeature');
  expect((error as DynamicFailure).message).toBe(
    'HW-75 Dynamic does not support Knob.',
  );
});
