import {expect, test} from 'bun:test';
import {createDynamicDriver, type Exchange} from '../src/utils/zmkx-driver';
import {FRAME_BYTES, HEIGHT, WIDTH} from '../src/utils/hw75-constants';
import {zmkxCodec} from '../src/utils/zmkx-protocol';
import {
  boolField,
  bytesField,
  parseFields,
  replyBuffer,
  uintField,
} from '../src/utils/zmkx-wire';
import {
  pbBool,
  pbBytes,
  pbText,
  pbUint,
  replyBody,
  replyMessage,
} from './zmkx-test-helpers';

function readDelimited(data: Uint8Array) {
  let value = 0;
  let shift = 0;
  let pos = 0;
  while (pos < data.length) {
    const byte = data[pos++];
    value += (byte & 0x7f) * 2 ** shift;
    if (byte < 128) break;
    shift += 7;
  }
  return data.subarray(pos, pos + value);
}

function requestParts(request: Uint8Array) {
  const fields = parseFields(readDelimited(request));
  const action = uintField(fields, 1, true)!;
  const payloadField = fields.find((field) => field.id !== 1)!;
  expect(payloadField.wire).toBe(2);
  return {
    action,
    payload: parseFields(payloadField.value as Uint8Array),
  };
}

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

function imageBits() {
  return Uint8Array.from(
    {length: FRAME_BYTES},
    (_, index) => (index * 53 + 7) & 0xff,
  );
}

function stateFields() {
  return [
    ...pbBool(1, true),
    ...pbUint(2, 0x12345678),
    ...pbUint(3, 200),
    ...pbBool(4, true),
    ...pbBool(5, false),
    ...pbUint(6, WIDTH),
    ...pbUint(7, HEIGHT),
    ...pbBytes(8, imageBits()),
  ];
}

test('maps readback feature ids 17-20 and decodes them from VERSION', () => {
  const info = zmkxCodec.device.read(versionReply([17, 18, 19, 20]));
  expect(info.features).toEqual([
    'knobPrefPatch',
    'rgbSpeed',
    'knobActiveLayer',
    'einkReadback',
  ]);
  expect(info.rawFeatures).toEqual([17, 18, 19, 20]);
});

test('knob config decodes active_layer while tolerating old replies', () => {
  const withActive = Uint8Array.from(
    replyBody(3, 5, [...pbBool(1, false), ...pbUint(2, 2), ...pbUint(6, 1)]),
  );
  expect(zmkxCodec.knob.readConfigReply(withActive)).toEqual({
    demo: false,
    mode: 2,
    prefs: [],
    activeLayer: 1,
  });
  const old = Uint8Array.from(
    replyBody(3, 5, [...pbBool(1, false), ...pbUint(2, 2)]),
  );
  expect('activeLayer' in zmkxCodec.knob.readConfigReply(old)).toBe(false);
});

test('RGB state reads and writes absolute speed', () => {
  const reply = Uint8Array.from(
    replyBody(6, 6, [...pbBool(1, true), ...pbUint(4, 4)]),
  );
  expect(zmkxCodec.rgb.readStateReply(reply)).toEqual({on: true, speed: 4});
  expect(
    zmkxCodec.rgb.readStateReply(
      Uint8Array.from(replyBody(6, 6, [...pbBool(1, true)])),
    ),
  ).toEqual({on: true});

  const request = requestParts(
    zmkxCodec.rgb.setStateRequest({on: true, effect: 1, speed: 2}),
  );
  expect(request.action).toBe(8);
  expect(uintField(request.payload, 1, true)).toBe(1);
  expect(uintField(request.payload, 3, true)).toBe(1);
  expect(uintField(request.payload, 4, true)).toBe(2);

  expect(() => zmkxCodec.rgb.setStateRequest({on: true, speed: 0})).toThrow(
    'Invalid RGB speed.',
  );
  expect(() => zmkxCodec.rgb.setStateRequest({on: true, speed: 6})).toThrow(
    'Invalid RGB speed.',
  );
  for (const speed of [0, 6]) {
    const bad = Uint8Array.from(
      replyBody(6, 6, [...pbBool(1, true), ...pbUint(4, speed)]),
    );
    expect(() => zmkxCodec.rgb.readStateReply(bad)).toThrow('Invalid reply');
  }
});

test('E-Ink upload encodes threshold, invert and dither options', () => {
  const bits = imageBits();
  const request = requestParts(
    zmkxCodec.image.request(99, bits, {
      threshold: 200,
      invert: true,
      dither: true,
    }),
  );
  expect(request.action).toBe(7);
  expect(uintField(request.payload, 1, true)).toBe(99);
  expect(uintField(request.payload, 2, true)).toBe(FRAME_BYTES);
  expect(bytesField(request.payload, 3, true)).toEqual(bits);
  expect(uintField(request.payload, 9, true)).toBe(200);
  expect(boolField(request.payload, 10, true)).toBe(true);
  expect(boolField(request.payload, 11, true)).toBe(true);

  const plain = requestParts(zmkxCodec.image.request(1, bits));
  expect(uintField(plain.payload, 9, false)).toBeUndefined();
  expect(boolField(plain.payload, 10, false)).toBeUndefined();
  expect(boolField(plain.payload, 11, false)).toBeUndefined();

  for (const threshold of [-1, 1.5, 0x10000, Number.NaN]) {
    expect(() => zmkxCodec.image.request(1, bits, {threshold})).toThrow(
      'Invalid image threshold.',
    );
  }
});

test('E-Ink state requests use EINK_GET_STATE and decode present state', () => {
  const request = requestParts(zmkxCodec.image.getStateRequest());
  expect(request.action).toBe(16);
  expect(request.payload).toEqual([]);

  const absent = Uint8Array.from(replyBody(16, 13, [...pbBool(1, false)]));
  expect(zmkxCodec.image.readStateReply(absent)).toEqual({present: false});

  const bits = imageBits();
  const present = Uint8Array.from(replyBody(16, 13, stateFields()));
  expect(zmkxCodec.image.readStateReply(present)).toEqual({
    present: true,
    id: 0x12345678,
    threshold: 200,
    invert: true,
    dither: false,
    width: WIDTH,
    height: HEIGHT,
    bits,
  });

  const badReplies = [
    [...pbBool(1, true)],
    [
      ...pbBool(1, true),
      ...pbUint(2, 1),
      ...pbUint(3, 128),
      ...pbBool(4, false),
      ...pbBool(5, false),
      ...pbUint(6, WIDTH - 1),
      ...pbUint(7, HEIGHT),
      ...pbBytes(8, bits),
    ],
    [
      ...pbBool(1, true),
      ...pbUint(2, 1),
      ...pbUint(3, 128),
      ...pbBool(4, false),
      ...pbBool(5, false),
      ...pbUint(6, WIDTH),
      ...pbUint(7, HEIGHT),
      ...pbBytes(8, bits.slice(1)),
    ],
    [
      ...pbBool(1, true),
      ...pbUint(2, 1),
      ...pbUint(3, 0x10000),
      ...pbBool(4, false),
      ...pbBool(5, false),
      ...pbUint(6, WIDTH),
      ...pbUint(7, HEIGHT),
      ...pbBytes(8, bits),
    ],
    [...pbUint(1, 2)],
  ];
  for (const fieldsForReply of badReplies) {
    expect(() =>
      zmkxCodec.image.readStateReply(
        Uint8Array.from(replyBody(16, 13, fieldsForReply)),
      ),
    ).toThrow('Invalid reply');
  }
});

test('wire reply buffer accepts a full E-Ink state reply larger than 4 KiB', () => {
  const message = Uint8Array.from(replyMessage(16, 13, stateFields()));
  expect(message.length).toBeGreaterThan(4096);
  const expected = Uint8Array.from(replyBody(16, 13, stateFields()));
  const append = replyBuffer();
  let body: Uint8Array | undefined;
  for (let offset = 0; offset < message.length; offset += 62) {
    const chunk = message.slice(offset, offset + 62);
    const report = new Uint8Array(63);
    report[0] = chunk.length;
    report.set(chunk, 1);
    body = append(new DataView(report.buffer));
  }
  expect(body).toEqual(expected);
  const state = zmkxCodec.image.readStateReply(body!);
  expect(state.present).toBe(true);
  if (state.present) {
    expect(state.bits).toEqual(imageBits());
  }
});

test('driver gates E-Ink readback and forwards upload options', async () => {
  const version = versionReply([2, 20]);
  const stateReply = Uint8Array.from(
    replyBody(16, 13, [
      ...pbBool(1, true),
      ...pbUint(2, 7),
      ...pbUint(3, 180),
      ...pbBool(4, false),
      ...pbBool(5, true),
      ...pbUint(6, WIDTH),
      ...pbUint(7, HEIGHT),
      ...pbBytes(8, imageBits()),
    ]),
  );
  const requests: Uint8Array[] = [];
  const exchange: Exchange = async (request, decode) => {
    requests.push(request);
    if (requests.length === 1) return decode(version);
    if (requests.length === 2) return decode(stateReply);
    const {payload} = requestParts(request);
    const id = uintField(payload, 1, true)!;
    return decode(Uint8Array.from(replyBody(7, 7, [...pbUint(1, id)])));
  };
  const driver = await createDynamicDriver({
    device: {productName: 'HW-75 Dynamic', vendorId: 1, productId: 2},
    exchange,
  });
  expect(driver.supports('einkReadback')).toBe(true);
  expect(await driver.eink.getState()).toEqual({
    present: true,
    id: 7,
    threshold: 180,
    invert: false,
    dither: true,
    width: WIDTH,
    height: HEIGHT,
    bits: imageBits(),
  });
  const id = await driver.upload(imageBits(), undefined, {
    threshold: 200,
    invert: true,
    dither: false,
  });
  expect(typeof id).toBe('number');
  const payload = requestParts(requests[2]!).payload;
  expect(uintField(payload, 9, true)).toBe(200);
  expect(boolField(payload, 10, true)).toBe(true);
  expect(boolField(payload, 11, true)).toBe(false);
});

test('driver rejects E-Ink readback when the feature is unavailable', async () => {
  const requests: Uint8Array[] = [];
  const exchange: Exchange = async (request, decode) => {
    requests.push(request);
    return decode(versionReply([2]));
  };
  const driver = await createDynamicDriver({
    device: {vendorId: 1, productId: 2},
    exchange,
  });
  expect(driver.supports('einkReadback')).toBe(false);
  await expect(driver.eink.getState()).rejects.toThrow(
    'does not support E-Ink readback',
  );
  expect(requests).toHaveLength(1);
});
