import {expect, spyOn, test} from 'bun:test';
import {loadImage, monochrome} from './eink-image';
import {connectDynamic, connectGrantedDynamic} from './zmkx';
import {zmkxCodec, VU_STYLE_MAX_BYTES} from './zmkx-protocol';
import {replyBuffer, reports} from './zmkx-wire';

const {
  device: {read: readVersion},
  motor: {
    getStateRequest: getMotorStateRequest,
    readStateReply: readMotorStateReply,
  },
  knob: {
    getConfigRequest: getKnobConfigRequest,
    readConfigReply: readKnobConfigReply,
    setDemoConfigRequest: setKnobConfigRequest,
    readSetConfigReply: readKnobSetConfigReply,
    setLayoutRequest: setKnobLayoutRequest,
    readLayoutReply: readKnobLayoutReply,
    updatePrefRequest: updateKnobPrefRequest,
    readPrefReply: readKnobPrefReply,
  },
  rgb: {
    getStateRequest: getRgbStateRequest,
    readStateReply: readRgbStateReply,
    setStateRequest: setRgbStateRequest,
    readSetStateReply: readRgbSetStateReply,
    controlRequest: rgbControlRequest,
    readControlReply: readRgbControlReply,
    getIndicatorRequest: getRgbIndicatorRequest,
    readIndicatorReply: readRgbIndicatorReply,
    setIndicatorRequest: setRgbIndicatorRequest,
    readSetIndicatorReply: readRgbSetIndicatorReply,
  },
  screen: {
    readConfigReply: readScreenConfigReply,
    setConfigRequest: setScreenConfigRequest,
    setVuStyleRequest,
    readVuStyleReply,
  },
  image: {
    request: imageRequest,
    checkReply: checkImageReply,
  },
} = zmkxCodec;
import {VU_STYLES} from './vu-styles';
import {isKeybindKeycode} from './keybind-keycode';
import {
  DEFAULT_KNOB_ICON,
  KNOB_ICONS,
  isKnobIcon,
  knobIconLabel,
} from './knob-icons';

const frame = new Uint8Array(4736);
const version = [
  17, 8, 1, 26, 13, 10, 1, 90, 18, 1, 77, 26, 1, 65, 34, 2, 16, 1,
];

function packet(payload) {
  const bytes = new Uint8Array(64);
  bytes[1] = payload.length;
  bytes.set(payload, 2);
  return new DataView(bytes.buffer, 1, 63);
}

function pbVarint(value) {
  const bytes = [];
  while (value >= 128) {
    bytes.push((value % 128) | 0x80);
    value = Math.floor(value / 128);
  }
  bytes.push(value);
  return bytes;
}

function pbUint(field, value) {
  return [...pbVarint(field * 8), ...pbVarint(value)];
}

function pbBool(field, value) {
  return pbUint(field, value ? 1 : 0);
}

function pbBytes(field, value) {
  const bytes = Array.from(value);
  return [...pbVarint(field * 8 + 2), ...pbVarint(bytes.length), ...bytes];
}

function pbText(field, value) {
  return pbBytes(field, new TextEncoder().encode(value));
}

function pbFloat(field, value) {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setFloat32(0, value, true);
  return [...pbVarint(field * 8 + 5), ...bytes];
}

function pbDelimited(fields) {
  return [...pbVarint(fields.length), ...fields];
}

function replyBody(action, tag, fields) {
  return [...pbUint(1, action), ...pbBytes(tag, fields)];
}

function replyMessage(action, tag, fields) {
  return pbDelimited(replyBody(action, tag, fields));
}

const fullVersion = replyMessage(1, 3, [
  ...pbText(1, 'Z'),
  ...pbText(2, 'M'),
  ...pbText(3, 'A'),
  ...pbBytes(
    4,
    [1, 5, 6, 2, 3, 4, 7, 8, 9].flatMap((id) => pbBool(id, true)),
  ),
]);

function fakeHid(versionReply = version) {
  const session = new AbortController();
  const sent = [];
  let active = true;
  session.signal.addEventListener('abort', () => {
    active = false;
  });
  const report = {reportId: 1, items: [{reportSize: 8, reportCount: 63}]};
  const collection = {
    usagePage: 0xff14,
    usage: 1,
    inputReports: [report],
    outputReports: [report],
  };
  const device = Object.assign(new EventTarget(), {
    vendorId: 0x1d50,
    productId: 0x615e,
    productName: 'HW-75 Dynamic',
    collections: [collection],
    opened: false,
    async open() {
      this.opened = true;
    },
    async close() {
      this.opened = false;
    },
    async sendReport(id, data) {
      expect(id).toBe(1);
      expect(data.length).toBe(63);
      sent.push(data);
      if (sent.length === 1) respond(versionReply);
    },
  });
  const hid = Object.assign(new EventTarget(), {
    requestDevice: async () => [device],
    getDevices: async () => [],
  });
  function respond(payload, reportId = 1) {
    if (!active) return;
    for (let pos = 0; pos < payload.length; pos += 62) {
      const chunk = payload.slice(pos, pos + 62);
      const bytes = new Uint8Array(64);
      bytes[1] = chunk.length;
      bytes.set(chunk, 2);
      device.dispatchEvent(
        Object.assign(new Event('inputreport'), {
          device,
          reportId,
          data: new DataView(bytes.buffer, 1, 63),
        }),
      );
      if (!active) return;
    }
  }
  return {hid, device, collection, sent, session, respond};
}

test('preview, threshold and MSB-first white pixels agree across rows', async () => {
  const rgba = new Uint8ClampedArray(128 * 296 * 4);
  for (const i of [0, 2, 7, 8, 128, 128 * 296 - 1]) {
    rgba.set([128, 128, 128, 255], i * 4);
  }
  const {bits, pixels} = monochrome(rgba, 128, false);
  expect(bits.length).toBe(4736);
  expect([bits[0], bits[1], bits[16], bits.at(-1)]).toEqual([
    0xa1, 128, 128, 1,
  ]);
  expect([...pixels.slice(0, 8)]).toEqual([255, 255, 255, 255, 0, 0, 0, 255]);
  expect(monochrome(rgba, 128, true).bits[0]).toBe(0x5e);
  expect(monochrome(rgba, 129, false).bits[0]).toBe(0);
  const dithered = monochrome(rgba, 128, false, true);
  expect(dithered.bits.length).toBe(4736);
  expect(dithered.pixels.length).toBe(rgba.length);
  expect(dithered.bits.some((byte) => byte !== 0)).toBe(true);
  expect([...new Set(dithered.pixels)].sort((a, b) => a - b)).toEqual([0, 255]);
  await expect(loadImage(new File(['<svg/>'], 'fake.png'))).rejects.toThrow(
    'PNG',
  );
});

test('delimited full-frame protobuf and short/empty outbound terminators', () => {
  const encoded = imageRequest(1, frame);
  expect([...encoded.slice(0, 15)]).toEqual([
    141, 37, 8, 7, 42, 136, 37, 8, 1, 16, 128, 37, 26, 128, 37,
  ]);
  expect(() => imageRequest(1, frame.slice(1))).toThrow();
  expect([...reports(encoded)].at(-1)[0]).toBe(39);
  expect([...reports(new Uint8Array(124))].map((p) => p[0])).toEqual([
    62, 62, 0,
  ]);
});

test('inbound fragments honor DataView offsets and delimited length, not padding or EOF', () => {
  const append = replyBuffer();
  expect(append(packet([123, ...new Uint8Array(61)]))).toBeUndefined();
  expect(append(packet(new Uint8Array(62))).length).toBe(123);
  expect(() => replyBuffer()(packet([8, 1]))).toThrow();
  expect(() => replyBuffer()(packet([0x80, 0x80, 0x80, 0x80, 0x80]))).toThrow();
  expect(() => readVersion(Uint8Array.from(version.slice(1, -1)))).toThrow();
  expect(() => readVersion(Uint8Array.of(8, 1, 26, 0))).toThrow();
  expect(() => checkImageReply(Uint8Array.of(8, 7, 58, 2, 8, 9), 10)).toThrow(
    'ID',
  );
});

test('auto-connects only to a previously granted Dynamic', async () => {
  const {hid, session, device, sent} = fakeHid();
  expect(await connectGrantedDynamic(hid, session)).toBeUndefined();
  expect(device.opened).toBe(false);
  expect(sent).toHaveLength(0);

  const otherDevice = Object.assign(new EventTarget(), {
    vendorId: 0x1d50,
    productId: 0x615f,
    productName: 'Other HID device',
    collections: device.collections,
    opened: false,
    async open() {
      this.opened = true;
    },
  });
  let requested = false;
  hid.requestDevice = async () => {
    requested = true;
    return [device];
  };
  hid.getDevices = async () => [otherDevice, device];

  const dynamic = await connectGrantedDynamic(hid, session);
  expect(dynamic.version.app).toBe('A');
  expect(device.opened).toBe(true);
  expect(requested).toBe(false);
  expect(sent).toHaveLength(1);
  session.abort();
  expect(device.opened).toBe(false);
});

test('rejects ambiguous, incorrect or absent devices before opening a handle', async () => {
  for (const change of [
    ({collection}) => (collection.usage = 2),
    ({collection}) => (collection.usagePage = 0xff60),
    ({collection}) => (collection.outputReports = [{reportId: 2}]),
    ({collection}) => (collection.inputReports[0].items[0].reportCount = 32),
    ({collection}) => delete collection.outputReports[0].items,
    ({hid, device}) => (hid.requestDevice = async () => [device, device]),
    ({hid}) => (hid.requestDevice = async () => []),
  ]) {
    const mock = fakeHid();
    change(mock);
    await expect(connectDynamic(mock.hid, mock.session)).rejects.toThrow();
    expect(mock.sent).toHaveLength(0);
    expect(mock.device.opened).toBe(false);
  }
});

test('accepts compatible report descriptors regardless of USB product name', async () => {
  const {hid, session, device} = fakeHid();
  device.productName = 'Generic HID Device';
  const dynamic = await connectDynamic(hid, session);
  expect(dynamic.version.app).toBe('A');
  session.abort();
});

test('no upload capability without a matching VERSION reply and features.eink', async () => {
  for (const [payload, reportId] of [
    [version, 2],
    [version.with(2, 7), 1],
  ]) {
    const {device, hid, session, respond} = fakeHid();
    device.sendReport = async () => respond(payload, reportId);
    await expect(connectDynamic(hid, session)).rejects.toThrow();
    expect(device.opened).toBe(false);
  }
  const noEink = fakeHid();
  noEink.device.sendReport = async (id, data) => {
    noEink.sent.push(data);
    if (noEink.sent.length === 1) noEink.respond(version.with(-1, 0));
  };
  const dynamic = await connectDynamic(noEink.hid, noEink.session);
  expect(dynamic.supports('eink')).toBe(false);
  expect([...dynamic.features]).toEqual([]);
  expect([...dynamic.rawFeatures]).toEqual([]);
  await expect(dynamic.upload(frame)).rejects.toThrow('does not support E-Ink');
  expect(noEink.sent).toHaveLength(1);
  noEink.session.abort();
  expect(noEink.device.opened).toBe(false);
});

test('only VERSION until explicit upload; matching ID required for completion', async () => {
  const {hid, session, device, sent, respond} = fakeHid();
  const dynamic = await connectDynamic(hid, session);
  expect(dynamic.device).toEqual({
    productName: 'HW-75 Dynamic',
    vendorId: 0x1d50,
    productId: 0x615e,
  });
  expect(dynamic.version).toEqual({zephyr: 'Z', zmk: 'M', app: 'A'});
  expect([...dynamic.features]).toEqual(['eink']);
  expect([...dynamic.rawFeatures]).toEqual([2]);
  expect(dynamic.supports('eink')).toBe(true);
  expect(dynamic.supports('rgb')).toBe(false);
  expect(sent).toHaveLength(1);
  expect([...sent[0].slice(0, 6)]).toEqual([5, 4, 8, 1, 18, 0]);
  const id = await dynamic.upload(frame, (percent) => {
    if (percent !== 100) return;
    expect(sent.length).toBe(78);
    const first = sent[1];
    let end = 9;
    while (first[end] & 128) end++;
    const image = first.slice(8, end + 1);
    respond([4 + image.length, 8, 7, 58, image.length, ...image]);
  });
  expect(typeof id).toBe('number');
  await expect(
    dynamic.upload(frame, (percent) => {
      if (percent === 100) respond([6, 8, 7, 58, 2, 8, 1], 2);
    }),
  ).rejects.toThrow('Invalid reply');
  expect(device.opened).toBe(false);
});

test('disconnect stops a stalled write and prevents later reports or re-use', async () => {
  const {hid, session, device, sent} = fakeHid();
  const dynamic = await connectDynamic(hid, session);
  const pending = Promise.withResolvers();
  device.sendReport = (_, data) => {
    sent.push(data);
    return pending.promise;
  };
  const upload = dynamic.upload(frame, () => {});
  hid.dispatchEvent(Object.assign(new Event('disconnect'), {device}));
  await expect(upload).rejects.toThrow('disconnected');
  pending.resolve();
  await expect(dynamic.upload(frame, () => {})).rejects.toThrow('disconnected');
  expect(sent).toHaveLength(2);
});

test('timeout releases the device even if no reply arrives', async () => {
  const {hid, session, device} = fakeHid();
  device.sendReport = async () => {};
  const timer = spyOn(globalThis, 'setTimeout').mockImplementationOnce((fn) =>
    setImmediate(fn),
  );
  try {
    await expect(connectDynamic(hid, session)).rejects.toThrow('timed out');
    expect(device.opened).toBe(false);
  } finally {
    timer.mockRestore();
  }
});

test('VERSION exposes all enabled features and rejects malformed flags', () => {
  const payload = [
    8, 1, 26, 17, 10, 1, 90, 18, 1, 77, 26, 1, 65, 34, 6, 8, 1, 16, 1, 24, 1,
  ];
  expect(readVersion(Uint8Array.from(payload))).toEqual({
    zephyr: 'Z',
    zmk: 'M',
    app: 'A',
    features: ['rgb', 'eink', 'knob'],
    rawFeatures: [1, 2, 3],
  });
  const malformed = payload.with(-1, 2);
  expect(() => readVersion(Uint8Array.from(malformed))).toThrow(
    'Invalid reply',
  );
});

test('open failure aborts the session and rejects', async () => {
  const {hid, session, device} = fakeHid();
  device.open = async () => {
    throw new Error('open failed');
  };
  await expect(connectDynamic(hid, session)).rejects.toThrow('open failed');
  expect(session.signal.aborted).toBe(true);
  expect(session.signal.reason.message).toBe('open failed');
  expect(device.opened).toBe(false);
});

test('encodes typed requests for the existing ZMKX actions', () => {
  expect([...getMotorStateRequest()]).toEqual([4, 8, 2, 18, 0]);
  expect([...getKnobConfigRequest()]).toEqual([4, 8, 3, 18, 0]);
  expect([...getRgbStateRequest()]).toEqual([4, 8, 6, 18, 0]);
  expect([...getRgbIndicatorRequest()]).toEqual([4, 8, 10, 18, 0]);
  expect([...rgbControlRequest(12)]).toEqual([6, 8, 5, 34, 2, 8, 12]);
  expect([
    ...setRgbStateRequest({
      on: true,
      color: {h: 123, s: 45, b: 67},
      effect: 2,
    }),
  ]).toEqual([16, 8, 8, 58, 12, 8, 1, 18, 6, 8, 123, 16, 45, 24, 67, 24, 2]);
  expect([
    ...setRgbIndicatorRequest({
      enable: true,
      brightness: 200,
      hue: 120,
      saturation: 80,
      effect: 2,
    }),
  ]).toEqual([
    15, 8, 11, 66, 11, 8, 1, 16, 200, 1, 32, 120, 40, 80, 48, 2,
  ]);
  expect([...setKnobConfigRequest({demo: true, mode: 4})]).toEqual([
    8, 8, 4, 26, 4, 8, 1, 16, 4,
  ]);
  expect([...setKnobLayoutRequest({order: [2, 0, 1], disabled: [1]})]).toEqual([
    12, 8, 12, 74, 8, 8, 2, 8, 0, 8, 1, 16, 1,
  ]);
  expect([
    ...updateKnobPrefRequest({
      layerId: 2,
      active: true,
      mode: 6,
      ppr: 24,
      torqueLimit: 1.5,
    }),
  ]).toEqual([17, 8, 9, 50, 13, 8, 2, 24, 1, 32, 6, 40, 24, 53, 0, 0, 192, 63]);
});

test('validates request inputs before encoding', () => {
  expect(() => setKnobConfigRequest({demo: true, mode: 8})).toThrow(
    'Invalid knob mode',
  );
  expect(() => setKnobLayoutRequest({order: [], disabled: []})).toThrow(
    'knob layer order',
  );
  expect(() => setKnobLayoutRequest({order: [0, 0], disabled: []})).toThrow(
    'knob layer order',
  );
  expect(() => setKnobLayoutRequest({order: [0], disabled: [1, 1]})).toThrow(
    'knob layer disabled list',
  );
  expect(() => setKnobLayoutRequest({order: [0], disabled: [-1]})).toThrow(
    'knob layer disabled list',
  );
  expect(() =>
    updateKnobPrefRequest({layerId: 0, active: true, ppr: 7}),
  ).toThrow('PPR');
  expect(() =>
    updateKnobPrefRequest({layerId: 0, active: true, ppr: 97}),
  ).toThrow('PPR');
  expect(() =>
    updateKnobPrefRequest({
      layerId: 0,
      active: true,
      torqueLimit: Number.NaN,
    }),
  ).toThrow('torque');
  expect(() =>
    updateKnobPrefRequest({layerId: 0, active: true, torqueLimit: 3.1}),
  ).toThrow('torque');
  expect(() => updateKnobPrefRequest({layerId: -1, active: true})).toThrow();
  expect(() => rgbControlRequest(13)).toThrow('RGB command');
  expect(() => setRgbStateRequest({on: true, effect: 4})).toThrow('RGB effect');
  expect(() =>
    setRgbStateRequest({on: true, color: {h: 1, s: 2, b: -1}}),
  ).toThrow();
  expect(() => setRgbIndicatorRequest({brightness: 256})).toThrow(
    'brightness',
  );
  expect(() => setRgbIndicatorRequest({hue: 360})).toThrow('hue');
  expect(() => setRgbIndicatorRequest({saturation: 101})).toThrow(
    'saturation',
  );
  expect(() => setRgbIndicatorRequest({effect: 4})).toThrow('effect');
  expect(() => setRgbIndicatorRequest({})).toThrow('No RGB indicator');
});

test('decodes motor, knob, RGB and indicator replies', () => {
  const motor = replyBody(2, 4, [
    ...pbUint(1, 1234),
    ...pbUint(2, 1),
    ...pbFloat(3, 1.25),
    ...pbFloat(4, -2.5),
    ...pbFloat(5, 3.5),
    ...pbFloat(6, 0),
    ...pbFloat(7, 1.5),
  ]);
  expect(readMotorStateReply(Uint8Array.from(motor))).toEqual({
    timestamp: 1234,
    controlMode: 1,
    currentAngle: 1.25,
    currentVelocity: -2.5,
    targetAngle: 3.5,
    targetVelocity: 0,
    targetVoltage: 1.5,
  });

  const pref = [
    ...pbUint(1, 0),
    ...pbText(2, 'Base'),
    ...pbBool(3, true),
    ...pbUint(4, 2),
    ...pbUint(5, 24),
    ...pbFloat(6, 1.5),
  ];
  const knobFields = [
    ...pbBool(1, true),
    ...pbUint(2, 1),
    ...pbBytes(5, pref),
    ...pbBytes(5, [...pbUint(1, 1), ...pbBool(3, false)]),
  ];
  expect(
    readKnobConfigReply(Uint8Array.from(replyBody(3, 5, knobFields))),
  ).toEqual({
    demo: true,
    mode: 1,
    prefs: [
      {
        layerId: 0,
        layerName: 'Base',
        active: true,
        mode: 2,
        ppr: 24,
        torqueLimit: 1.5,
      },
      {layerId: 1, active: false},
    ],
  });
  expect(
    readKnobSetConfigReply(Uint8Array.from(replyBody(4, 5, knobFields))),
  ).toEqual({
    demo: true,
    mode: 1,
    prefs: [
      {
        layerId: 0,
        layerName: 'Base',
        active: true,
        mode: 2,
        ppr: 24,
        torqueLimit: 1.5,
      },
      {layerId: 1, active: false},
    ],
  });
  expect(readKnobPrefReply(Uint8Array.from(replyBody(9, 8, pref)))).toEqual({
    layerId: 0,
    layerName: 'Base',
    active: true,
    mode: 2,
    ppr: 24,
    torqueLimit: 1.5,
  });
  const layoutFields = [
    ...pbBool(1, false),
    ...pbUint(2, 2),
    ...pbBytes(5, [
      ...pbUint(1, 1),
      ...pbText(2, 'Scroll'),
      ...pbBool(3, false),
      ...pbBool(7, true),
    ]),
    ...pbBytes(5, [
      ...pbUint(1, 0),
      ...pbText(2, 'Volume'),
      ...pbBool(3, false),
      ...pbBool(7, false),
    ]),
  ];
  expect(
    readKnobLayoutReply(Uint8Array.from(replyBody(12, 10, layoutFields))),
  ).toEqual({
    demo: false,
    mode: 2,
    prefs: [
      {
        layerId: 1,
        layerName: 'Scroll',
        active: false,
        disabled: true,
      },
      {
        layerId: 0,
        layerName: 'Volume',
        active: false,
        disabled: false,
      },
    ],
  });

  const rgbFields = [
    ...pbBool(1, true),
    ...pbBytes(2, [...pbUint(1, 120), ...pbUint(2, 80), ...pbUint(3, 60)]),
    ...pbUint(3, 3),
  ];
  const rgb = {on: true, color: {h: 120, s: 80, b: 60}, effect: 3};
  expect(
    readRgbControlReply(Uint8Array.from(replyBody(5, 6, rgbFields))),
  ).toEqual(rgb);
  expect(
    readRgbStateReply(Uint8Array.from(replyBody(6, 6, rgbFields))),
  ).toEqual(rgb);
  expect(
    readRgbSetStateReply(Uint8Array.from(replyBody(8, 6, rgbFields))),
  ).toEqual(rgb);

  const indicatorFields = [
    ...pbBool(1, true),
    ...pbUint(2, 200),
    ...pbUint(4, 120),
    ...pbUint(5, 80),
    ...pbUint(6, 3),
  ];
  const indicator = {
    enable: true,
    brightness: 200,
    hue: 120,
    saturation: 80,
    effect: 3,
  };
  expect(
    readRgbIndicatorReply(Uint8Array.from(replyBody(10, 9, indicatorFields))),
  ).toEqual(indicator);
  expect(
    readRgbSetIndicatorReply(
      Uint8Array.from(replyBody(11, 9, indicatorFields)),
    ),
  ).toEqual(indicator);
  expect(
    readRgbStateReply(Uint8Array.from(replyBody(6, 6, [...pbBool(1, false)]))),
  ).toEqual({on: false});
});

test('VERSION exposes RGB indicator effect feature', () => {
  const payload = replyBody(1, 3, [
    ...pbText(1, 'Z'),
    ...pbText(2, 'M'),
    ...pbText(3, 'A'),
    ...pbBytes(4, [...pbBool(6, true), ...pbBool(14, true)]),
  ]);
  expect(readVersion(Uint8Array.from(payload)).features).toEqual([
    'rgbIndicator',
    'rgbIndicatorEffect',
  ]);
});

test('rejects malformed, ambiguous and mismatched typed replies', () => {
  expect(() =>
    readMotorStateReply(
      Uint8Array.from(
        replyBody(2, 4, [
          ...pbUint(1, 1),
          ...pbUint(2, 3),
          ...pbFloat(3, 0),
          ...pbFloat(4, 0),
          ...pbFloat(5, 0),
          ...pbFloat(6, 0),
          ...pbFloat(7, 0),
        ]),
      ),
    ),
  ).toThrow();
  expect(() =>
    readMotorStateReply(
      Uint8Array.from(
        replyBody(2, 4, [
          ...pbUint(1, 1),
          ...pbUint(2, 0),
          // NaN fixed32 for current_angle (field 3, wire 5)
          29,
          0,
          0,
          192,
          127,
          ...pbFloat(4, 0),
          ...pbFloat(5, 0),
          ...pbFloat(6, 0),
          ...pbFloat(7, 0),
        ]),
      ),
    ),
  ).toThrow();
  expect(() =>
    readRgbStateReply(Uint8Array.from(replyBody(6, 6, []))),
  ).toThrow();
  expect(() =>
    readRgbStateReply(
      Uint8Array.from(
        replyBody(6, 6, [...pbBool(1, true), ...pbBool(1, false)]),
      ),
    ),
  ).toThrow();
  expect(() =>
    readRgbStateReply(Uint8Array.from(replyBody(6, 6, [...pbUint(1, 2)]))),
  ).toThrow();
  expect(() =>
    readRgbStateReply(
      Uint8Array.from(replyBody(6, 6, [...pbBool(1, true), ...pbUint(3, 9)])),
    ),
  ).toThrow();
  expect(() =>
    readRgbIndicatorReply(
      Uint8Array.from(replyBody(10, 9, [...pbUint(2, 256)])),
    ),
  ).toThrow();
  expect(() =>
    readRgbIndicatorReply(Uint8Array.from(replyBody(10, 9, [...pbUint(6, 4)]))),
  ).toThrow();
  expect(() =>
    readRgbStateReply(Uint8Array.from(replyBody(5, 6, [...pbBool(1, true)]))),
  ).toThrow();
  expect(() =>
    readRgbStateReply(
      Uint8Array.from([
        ...pbUint(1, 6),
        ...pbBytes(6, [...pbBool(1, true)]),
        ...pbUint(3, 1),
      ]),
    ),
  ).toThrow();
  expect(() =>
    readKnobPrefReply(
      Uint8Array.from(
        replyBody(9, 8, [
          ...pbUint(1, 0),
          ...pbBytes(2, [0xff]),
          ...pbBool(3, true),
        ]),
      ),
    ),
  ).toThrow();
});

test('driver serializes concurrent commands and decodes every capability', async () => {
  const {hid, device, session, sent, respond} = fakeHid(fullVersion);
  const driver = await connectDynamic(hid, session);
  expect(driver.supports('rgb')).toBe(true);
  expect(driver.supports('knobPrefs')).toBe(true);
  expect(driver.supports('knobLayout')).toBe(true);
  expect([...driver.rawFeatures]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect([...driver.features]).toEqual([
    'rgb',
    'eink',
    'knob',
    'knobPrefs',
    'rgbFullControl',
    'rgbIndicator',
    'knobProfileSwitch',
    'knobSpringReport',
    'knobLayout',
  ]);

  const motorFields = [
    ...pbUint(1, 1234),
    ...pbUint(2, 2),
    ...pbFloat(3, 90),
    ...pbFloat(4, 0),
    ...pbFloat(5, 90),
    ...pbFloat(6, 0),
    ...pbFloat(7, 1.5),
  ];
  const prefFields = [
    ...pbUint(1, 0),
    ...pbText(2, 'Base'),
    ...pbBool(3, true),
    ...pbUint(4, 3),
    ...pbUint(5, 24),
    ...pbFloat(6, 1.5),
  ];
  const knobFields = [
    ...pbBool(1, true),
    ...pbUint(2, 3),
    ...pbBytes(5, prefFields),
  ];
  const rgbFields = [
    ...pbBool(1, true),
    ...pbBytes(2, [...pbUint(1, 120), ...pbUint(2, 80), ...pbUint(3, 60)]),
    ...pbUint(3, 1),
  ];
  const indicatorFields = [
    ...pbBool(1, true),
    ...pbUint(2, 200),
    ...pbUint(4, 120),
    ...pbUint(5, 80),
    ...pbUint(6, 1),
  ];
  const replies = [
    replyMessage(2, 4, motorFields),
    replyMessage(3, 5, knobFields),
    replyMessage(4, 5, knobFields),
    replyMessage(9, 8, prefFields),
    replyMessage(12, 10, knobFields),
    replyMessage(5, 6, rgbFields),
    replyMessage(6, 6, rgbFields),
    replyMessage(8, 6, rgbFields),
    replyMessage(10, 9, indicatorFields),
    replyMessage(11, 9, indicatorFields),
  ];
  const requestActions = [];
  device.sendReport = async (id, data) => {
    sent.push(data);
    requestActions.push(data[3]);
    const reply = replies.shift();
    if (!reply) throw new Error('No scripted reply.');
    respond(reply);
  };

  const results = await Promise.all([
    driver.motor.getState(),
    driver.knob.getConfig(),
    driver.knob.setDemoConfig({demo: true, mode: 3}),
    driver.knob.updatePref({
      layerId: 0,
      active: true,
      mode: 3,
      ppr: 24,
      torqueLimit: 1.5,
    }),
    driver.knob.setLayout({order: [0], disabled: [0]}),
    driver.rgb.control(12),
    driver.rgb.getState(),
    driver.rgb.setState({
      on: true,
      color: {h: 120, s: 80, b: 60},
      effect: 1,
    }),
    driver.rgb.getIndicator(),
    driver.rgb.setIndicator({
      enable: true,
      brightness: 200,
      hue: 120,
      saturation: 80,
      effect: 1,
    }),
  ]);
  expect(results[0]).toEqual({
    timestamp: 1234,
    controlMode: 2,
    currentAngle: 90,
    currentVelocity: 0,
    targetAngle: 90,
    targetVelocity: 0,
    targetVoltage: 1.5,
  });
  expect(results[1].demo).toBe(true);
  expect(results[1].prefs).toEqual([
    {
      layerId: 0,
      layerName: 'Base',
      active: true,
      mode: 3,
      ppr: 24,
      torqueLimit: 1.5,
    },
  ]);
  expect(results[2].mode).toBe(3);
  expect(results[3]).toEqual({
    layerId: 0,
    layerName: 'Base',
    active: true,
    mode: 3,
    ppr: 24,
    torqueLimit: 1.5,
  });
  expect(results[4].prefs[0].layerId).toBe(0);
  for (let index = 5; index <= 7; index++) {
    expect(results[index]).toEqual({
      on: true,
      color: {h: 120, s: 80, b: 60},
      effect: 1,
    });
  }
  expect(results[8]).toEqual({
    enable: true,
    brightness: 200,
    hue: 120,
    saturation: 80,
    effect: 1,
  });
  expect(results[9]).toEqual(results[8]);
  expect(requestActions).toEqual([2, 3, 4, 9, 12, 5, 6, 8, 10, 11]);
  session.abort();
});

test('driver validates capabilities and inputs without closing the session', async () => {
  const {hid, device, session} = fakeHid();
  const driver = await connectDynamic(hid, session);
  for (const call of [
    () => driver.motor.getState(),
    () => driver.knob.getConfig(),
    () => driver.knob.setLayout({order: [0], disabled: []}),
    () => driver.rgb.getState(),
    () => driver.rgb.getIndicator(),
  ]) {
    await expect(call()).rejects.toThrow('does not support');
  }
  expect(session.signal.aborted).toBe(false);
  expect(device.opened).toBe(true);

  const full = fakeHid(fullVersion);
  const fullDriver = await connectDynamic(full.hid, full.session);
  await expect(
    fullDriver.knob.updatePref({layerId: 0, active: true, ppr: 1}),
  ).rejects.toThrow('PPR');
  await expect(
    fullDriver.knob.setLayout({order: [], disabled: []}),
  ).rejects.toThrow('knob layer order');
  await expect(fullDriver.rgb.setIndicator({})).rejects.toThrow(
    'No RGB indicator',
  );
  expect(full.session.signal.aborted).toBe(false);
  expect(full.sent).toHaveLength(1);
  full.session.abort();
});

test('encodes and decodes VU style uploads', () => {
  const program = Uint8Array.of(1, 2, 3);
  expect([...setVuStyleRequest(2, program)]).toEqual([
    11, 8, 15, 90, 7, 8, 2, 18, 3, 1, 2, 3,
  ]);
  expect(() => setVuStyleRequest(-1, program)).toThrow('VU style ID');
  expect(() => setVuStyleRequest(1, new Uint8Array())).toThrow(
    'VU style program',
  );
  expect(() => setVuStyleRequest(1, new Uint8Array(161))).toThrow(
    'VU style program',
  );
  expect(
    readVuStyleReply(Uint8Array.from(replyBody(15, 12, pbUint(1, 2))), 2),
  ).toBe(2);
  expect(() =>
    readVuStyleReply(Uint8Array.from(replyBody(15, 12, pbUint(1, 3))), 2),
  ).toThrow('VU style ID');
  expect(() =>
    readVuStyleReply(Uint8Array.from(replyBody(14, 12, pbUint(1, 2))), 2),
  ).toThrow();
});

test('screen config reply carries optional VU style id and language', () => {
  const fields = [
    ...pbUint(1, 500),
    ...pbUint(2, 400),
    ...pbUint(3, 5),
    ...pbUint(4, 1),
  ];
  expect(
    readScreenConfigReply(Uint8Array.from(replyBody(13, 11, fields))),
  ).toEqual({
    longPressMs: 500,
    heatHalfLifeMs: 400,
    wpmWindowS: 5,
    page: 1,
    pageOrder: [0, 1, 2],
    pageDisabled: [],
  });
  expect(
    readScreenConfigReply(
      Uint8Array.from(
        replyBody(13, 11, [...fields, ...pbUint(5, 2), ...pbUint(6, 1)]),
      ),
    ),
  ).toEqual({
    longPressMs: 500,
    heatHalfLifeMs: 400,
    wpmWindowS: 5,
    page: 1,
    vuStyleId: 2,
    language: 1,
    pageOrder: [0, 1, 2],
    pageDisabled: [],
  });
  expect([...setScreenConfigRequest({language: 1})]).toEqual([
    6, 8, 14, 82, 2, 48, 1,
  ]);
  expect([...setScreenConfigRequest({language: 2})]).toEqual([
    6, 8, 14, 82, 2, 48, 2,
  ]);
  expect(() => setScreenConfigRequest({language: 3})).toThrow(
    'screen language',
  );
  expect(() =>
    readScreenConfigReply(
      Uint8Array.from(replyBody(13, 11, [...fields, ...pbUint(6, 3)])),
    ),
  ).toThrow('Invalid reply');
});

test('screen config encodes and decodes modular page layout', () => {
  expect([
    ...setScreenConfigRequest({pageOrder: [2, 0, 1], pageDisabled: [1]}),
  ]).toEqual([12, 8, 14, 82, 8, 56, 2, 56, 0, 56, 1, 64, 1]);
  expect([
    ...setScreenConfigRequest({pageOrder: [0, 1, 2], pageDisabled: []}),
  ]).toEqual([10, 8, 14, 82, 6, 56, 0, 56, 1, 56, 2]);
  expect(() =>
    setScreenConfigRequest({pageOrder: [0, 1], pageDisabled: []}),
  ).toThrow('screen page order');
  expect(() =>
    setScreenConfigRequest({pageOrder: [0, 1, 1], pageDisabled: []}),
  ).toThrow('screen page order');
  expect(() =>
    setScreenConfigRequest({pageOrder: [0, 1, 3], pageDisabled: []}),
  ).toThrow('screen page order');
  expect(() =>
    setScreenConfigRequest({pageOrder: [0, 1, 2], pageDisabled: [1, 1]}),
  ).toThrow('screen page disabled list');
  expect(() =>
    setScreenConfigRequest({pageOrder: [0, 1, 2], pageDisabled: [3]}),
  ).toThrow('screen page disabled list');
  expect(() =>
    setScreenConfigRequest({pageOrder: [0, 1, 2], pageDisabled: [0, 1, 2]}),
  ).toThrow('At least one screen page');

  const fields = [
    ...pbUint(1, 500),
    ...pbUint(2, 400),
    ...pbUint(3, 5),
    ...pbUint(4, 1),
  ];
  const layoutFields = [
    ...pbUint(7, 2),
    ...pbUint(7, 0),
    ...pbUint(7, 1),
    ...pbUint(8, 0),
  ];
  const expected = {
    longPressMs: 500,
    heatHalfLifeMs: 400,
    wpmWindowS: 5,
    page: 1,
    pageOrder: [2, 0, 1],
    pageDisabled: [0],
  };
  expect(
    readScreenConfigReply(
      Uint8Array.from(replyBody(13, 11, [...fields, ...layoutFields])),
    ),
  ).toEqual(expected);
  expect(
    readScreenConfigReply(
      Uint8Array.from(
        replyBody(13, 11, [
          ...fields,
          ...pbBytes(7, [2, 0, 1]),
          ...pbBytes(8, [0]),
        ]),
      ),
    ),
  ).toEqual(expected);
  expect(() =>
    readScreenConfigReply(
      Uint8Array.from(
        replyBody(13, 11, [
          ...fields,
          ...pbUint(7, 0),
          ...pbUint(7, 0),
          ...pbUint(7, 1),
        ]),
      ),
    ),
  ).toThrow('Invalid reply');
  expect(() =>
    readScreenConfigReply(
      Uint8Array.from(
        replyBody(13, 11, [...fields, ...pbUint(7, 0), ...pbUint(7, 1)]),
      ),
    ),
  ).toThrow('Invalid reply');
  expect(() =>
    readScreenConfigReply(
      Uint8Array.from(
        replyBody(13, 11, [
          ...fields,
          ...pbUint(7, 2),
          ...pbUint(7, 0),
          ...pbUint(7, 1),
          ...pbUint(8, 0),
          ...pbUint(8, 0),
        ]),
      ),
    ),
  ).toThrow('Invalid reply');
  expect(() =>
    readScreenConfigReply(
      Uint8Array.from(
        replyBody(13, 11, [
          ...fields,
          ...pbUint(7, 2),
          ...pbUint(7, 0),
          ...pbUint(7, 1),
          ...pbUint(8, 0),
          ...pbUint(8, 1),
          ...pbUint(8, 2),
        ]),
      ),
    ),
  ).toThrow('Invalid reply');
  expect(() =>
    readScreenConfigReply(
      Uint8Array.from(replyBody(13, 11, [...fields, ...pbUint(8, 1)])),
    ),
  ).toThrow('Invalid reply');
});

test('VERSION exposes screen language feature', () => {
  const payload = replyBody(1, 3, [
    ...pbText(1, 'Z'),
    ...pbText(2, 'M'),
    ...pbText(3, 'A'),
    ...pbBytes(4, [
      ...pbBool(10, true),
      ...pbBool(11, true),
      ...pbBool(12, true),
    ]),
  ]);
  expect(readVersion(Uint8Array.from(payload)).features).toEqual([
    'screen',
    'screenVuStyle',
    'screenLanguage',
  ]);
});

test('VERSION exposes screen pages feature', () => {
  const payload = replyBody(1, 3, [
    ...pbText(1, 'Z'),
    ...pbText(2, 'M'),
    ...pbText(3, 'A'),
    ...pbBytes(4, [...pbBool(10, true), ...pbBool(15, true)]),
  ]);
  const info = readVersion(Uint8Array.from(payload));
  expect(info.features).toEqual(['screen', 'screenPages']);
  expect(info.rawFeatures).toEqual([10, 15]);
});

test('VU style library fits the bytecode limit and includes M2 and V2M', () => {
  expect(new Set(VU_STYLES.map((style) => style.id)).size).toBe(
    VU_STYLES.length,
  );
  const sizes = {1: 5, 2: 5, 3: 5, 4: 6, 5: 7, 6: 6, 7: 8};
  for (const style of VU_STYLES) {
    expect(style.program.length).toBeGreaterThan(0);
    expect(style.program.length).toBeLessThanOrEqual(VU_STYLE_MAX_BYTES);
    let pc = 0;
    while (pc < style.program.length) {
      const size = sizes[style.program[pc]];
      expect(size).toBeDefined();
      pc += size;
    }
    expect(pc).toBe(style.program.length);
  }
  const m2 = VU_STYLES.find((style) => style.key === 'm2');
  expect(m2).toBeDefined();
  // Ruler (axis + 11 ticks) + frame + heat fill + diagonal ghost band.
  expect(m2.program.length).toBe(76);
  expect([...m2.program.subarray(0, 5)]).toEqual([1, 8, 0, 1, 98]);
  expect([...m2.program.subarray(-16)]).toEqual([
    2, 10, 0, 20, 98, 3, 11, 1, 18, 96, 4, 11, 1, 18, 96, 0,
  ]);
  const v2m = VU_STYLES.find((style) => style.key === 'v2m');
  expect(v2m).toBeDefined();
  expect([...v2m.program]).toEqual([7, 1, 49, 29, 48, 26, 60, 2]);
});

test('knob keybind fields encode, decode and validate', () => {
  expect([
    ...updateKnobPrefRequest({
      layerId: 5,
      active: true,
      keyUp: 0x06,
      keyDown: 0x0106,
    }),
  ]).toEqual([13, 8, 9, 50, 9, 8, 5, 24, 1, 64, 6, 72, 134, 2]);
  expect(() =>
    updateKnobPrefRequest({layerId: 5, active: true, keyUp: -1}),
  ).toThrow('keybind keycode');
  expect(() =>
    updateKnobPrefRequest({layerId: 5, active: true, keyDown: 0x100000000}),
  ).toThrow('keybind keycode');

  const fields = [
    ...pbUint(1, 5),
    ...pbText(2, 'Keybind'),
    ...pbBool(3, true),
    ...pbBool(7, false),
    ...pbUint(8, 0x06),
    ...pbUint(9, 0x0106),
    ...pbUint(10, 1),
  ];
  expect(readKnobPrefReply(Uint8Array.from(replyBody(9, 8, fields)))).toEqual({
    layerId: 5,
    layerName: 'Keybind',
    active: true,
    disabled: false,
    keyUp: 0x06,
    keyDown: 0x0106,
    kind: 1,
  });
  expect(() =>
    readKnobPrefReply(
      Uint8Array.from(
        replyBody(9, 8, [...fields.slice(0, -2), ...pbUint(10, 2)]),
      ),
    ),
  ).toThrow('Invalid reply');
});

test('VERSION exposes knob keybind feature and keycode support matches firmware', () => {
  const payload = replyBody(1, 3, [
    ...pbText(1, 'Z'),
    ...pbText(2, 'M'),
    ...pbText(3, 'A'),
    ...pbBytes(4, [...pbBool(13, true)]),
  ]);
  expect(readVersion(Uint8Array.from(payload)).features).toEqual([
    'knobKeybind',
  ]);

  for (const code of [
    0, 0x04, 0x2c, 0x50, 0x52, 0xe0, 0x0106, 0x011d, 0xa8, 0xa9, 0xbd,
  ]) {
    expect(isKeybindKeycode(code)).toBe(true);
  }
  for (const code of [-1, 1, 0x03, 0x0101, 0x2000, 0x100000, 1.5]) {
    expect(isKeybindKeycode(code)).toBe(false);
  }
});

test('knob keybind supports mouse movement, buttons and vertical wheel keycodes', () => {
  for (const code of [
    0xcd, 0xce, 0xcf, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8,
    0xd9, 0xda, 0xf0, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9,
    0xfa,
  ]) {
    expect(isKeybindKeycode(code)).toBe(true);
  }
  for (const code of [
    0xdb, 0xdc, 0xfb, 0xfc, 0xdd, 0xde, 0xdf, 0xfd, 0xfe, 0xff, 0x1f9,
  ]) {
    expect(isKeybindKeycode(code)).toBe(false);
  }
});

test('VERSION exposes knob dynamic keybind feature', () => {
  const payload = replyBody(1, 3, [
    ...pbText(1, 'Z'),
    ...pbText(2, 'M'),
    ...pbText(3, 'A'),
    ...pbBytes(4, [...pbBool(13, true), ...pbBool(16, true)]),
  ]);
  expect(readVersion(Uint8Array.from(payload))).toEqual({
    zephyr: 'Z',
    zmk: 'M',
    app: 'A',
    features: ['knobKeybind', 'knobDynamicKeybind'],
    rawFeatures: [13, 16],
  });
});

test('knob icon catalog covers the firmware icon range', () => {
  expect(KNOB_ICONS).toHaveLength(180);
  expect(KNOB_ICONS[0].codepoint).toBe(0xf101);
  expect(KNOB_ICONS.at(-1).codepoint).toBe(0xf1b4);
  expect(new Set(KNOB_ICONS.map((icon) => icon.codepoint)).size).toBe(180);
  expect(
    KNOB_ICONS.every(
      (icon, index) => icon.codepoint === 0xf101 + index && icon.label,
    ),
  ).toBe(true);
  expect(isKnobIcon(DEFAULT_KNOB_ICON)).toBe(true);
  expect(isKnobIcon(0xf100)).toBe(false);
  expect(isKnobIcon(0xf1b5)).toBe(false);
  expect(knobIconLabel(DEFAULT_KNOB_ICON)).toBe('Chevron Double Down');
});

test('knob layer names and icons encode and validate', () => {
  expect([
    ...updateKnobPrefRequest({
      layerId: 5,
      active: true,
      layerName: 'A',
      icon: 0xf1ae,
    }),
  ]).toEqual([15, 8, 9, 50, 11, 8, 5, 18, 1, 65, 24, 1, 88, 174, 227, 3]);
  expect([
    ...updateKnobPrefRequest({
      layerId: 0,
      active: true,
      layerName: '鍵'.repeat(10) + 'a',
    }),
  ]).toEqual([
    41, 8, 9, 50, 37, 8, 0, 18, 31, 233, 141, 181, 233, 141, 181, 233, 141, 181,
    233, 141, 181, 233, 141, 181, 233, 141, 181, 233, 141, 181, 233, 141, 181,
    233, 141, 181, 233, 141, 181, 97, 24, 1,
  ]);
  expect(() =>
    updateKnobPrefRequest({layerId: 0, active: true, layerName: ''}),
  ).toThrow('layer name');
  expect(() =>
    updateKnobPrefRequest({layerId: 0, active: true, layerName: '   '}),
  ).toThrow('layer name');
  expect(() =>
    updateKnobPrefRequest({
      layerId: 0,
      active: true,
      layerName: 'a'.repeat(32),
    }),
  ).toThrow('layer name');
  expect(() =>
    updateKnobPrefRequest({
      layerId: 0,
      active: true,
      layerName: '鍵'.repeat(11),
    }),
  ).toThrow('layer name');
  expect(() =>
    updateKnobPrefRequest({
      layerId: 0,
      active: true,
      layerName: 'a'.repeat(31),
    }),
  ).not.toThrow();
  for (const icon of [0xf101, 0xf1b4]) {
    expect(() =>
      updateKnobPrefRequest({layerId: 0, active: true, icon}),
    ).not.toThrow();
  }
  for (const icon of [0xf100, 0xf1b5, 0xf101 + 0.5, -1]) {
    expect(() =>
      updateKnobPrefRequest({layerId: 0, active: true, icon}),
    ).toThrow('icon');
  }
});

test('knob replies decode custom names, icons and arbitrary fields robustly', () => {
  const fields = [
    ...pbUint(1, 7),
    ...pbText(2, '自訂名稱'),
    ...pbBool(3, true),
    ...pbUint(4, 6),
    ...pbUint(5, 48),
    ...pbFloat(6, 2.25),
    ...pbBool(7, false),
    ...pbUint(8, 0xf4),
    ...pbUint(9, 0xcd),
    ...pbUint(10, 1),
    ...pbUint(11, 0xf1ae),
    ...pbUint(12, 99),
    ...pbBytes(13, [1, 2, 3]),
  ];
  const expected = {
    layerId: 7,
    layerName: '自訂名稱',
    active: true,
    mode: 6,
    ppr: 48,
    torqueLimit: 2.25,
    disabled: false,
    keyUp: 0xf4,
    keyDown: 0xcd,
    kind: 1,
    icon: 0xf1ae,
  };
  expect(readKnobPrefReply(Uint8Array.from(replyBody(9, 8, fields)))).toEqual(
    expected,
  );

  const minimal = [...pbUint(1, 42), ...pbBool(3, true)];
  expect(
    readKnobPrefReply(Uint8Array.from(replyBody(9, 8, minimal))),
  ).toEqual({layerId: 42, active: true});
  for (const icon of [0xf101, 0xf1b4]) {
    expect(
      readKnobPrefReply(
        Uint8Array.from(
          replyBody(9, 8, [...pbUint(1, 2), ...pbBool(3, true), ...pbUint(11, icon)]),
        ),
      ),
    ).toEqual({layerId: 2, active: true, icon});
  }
  expect(
    readKnobPrefReply(
      Uint8Array.from(
        replyBody(9, 8, [...pbUint(1, 2), ...pbBool(3, true), ...pbUint(10, 0)]),
      ),
    ),
  ).toEqual({layerId: 2, active: true, kind: 0});
  for (const bad of [
    [...pbUint(1, 2), ...pbBool(3, true), ...pbUint(11, 0xf100)],
    [...pbUint(1, 2), ...pbBool(3, true), ...pbUint(11, 0xf1b5)],
    [...pbUint(1, 2), ...pbBool(3, true), ...pbUint(11, 0x100000000)],
    [...pbUint(1, 2), ...pbBool(3, true), ...pbBytes(11, [1])],
    [
      ...pbUint(1, 2),
      ...pbBool(3, true),
      ...pbUint(11, 0xf101),
      ...pbUint(11, 0xf102),
    ],
    [...pbUint(1, 2), ...pbBool(3, true), ...pbUint(10, 2)],
  ]) {
    expect(() =>
      readKnobPrefReply(Uint8Array.from(replyBody(9, 8, bad))),
    ).toThrow('Invalid reply');
  }
});

test('knob config snapshots preserve arbitrary dynamic slots in device order', () => {
  const prefs = [
    {
      layerId: 42,
      layerName: 'Mouse 滾輪',
      icon: 0xf1ae,
      active: true,
      mode: 2,
      ppr: 72,
      torqueLimit: 0.5,
      disabled: false,
      keyUp: 0xf9,
      keyDown: 0xfa,
      kind: 1,
    },
    {
      layerId: 7,
      layerName: '巨集鍵',
      icon: 0xf11c,
      active: false,
      mode: 0,
      disabled: true,
      kind: 1,
    },
    {
      layerId: 3,
      icon: 0xf1b4,
      active: true,
      keyUp: 0xcd,
      keyDown: 0xf4,
      kind: 1,
    },
  ];
  const fields = [
    ...pbBool(1, false),
    ...pbUint(2, 4),
    ...prefs.flatMap((pref, index) =>
      pbBytes(5, [
        ...pbUint(1, pref.layerId),
        ...(pref.layerName !== undefined ? pbText(2, pref.layerName) : []),
        ...pbBool(3, pref.active),
        ...(pref.mode !== undefined ? pbUint(4, pref.mode) : []),
        ...(pref.ppr !== undefined ? pbUint(5, pref.ppr) : []),
        ...(pref.torqueLimit !== undefined
          ? pbFloat(6, pref.torqueLimit)
          : []),
        ...(pref.disabled !== undefined ? pbBool(7, pref.disabled) : []),
        ...(pref.keyUp !== undefined ? pbUint(8, pref.keyUp) : []),
        ...(pref.keyDown !== undefined ? pbUint(9, pref.keyDown) : []),
        ...(pref.kind !== undefined ? pbUint(10, pref.kind) : []),
        ...(pref.icon !== undefined ? pbUint(11, pref.icon) : []),
        ...(index === 0 ? pbUint(14, 9) : []),
      ]),
    ),
  ];
  const snapshot = {demo: false, mode: 4, prefs};
  for (const [action, read] of [
    [3, readKnobConfigReply],
    [4, readKnobSetConfigReply],
  ]) {
    const decoded = read(Uint8Array.from(replyBody(action, 5, fields)));
    expect(decoded).toEqual(snapshot);
    expect(decoded.prefs.map((pref) => pref.layerId)).toEqual([42, 7, 3]);
  }
  const layout = readKnobLayoutReply(
    Uint8Array.from(replyBody(12, 10, fields)),
  );
  expect(layout).toEqual(snapshot);
  expect(layout.prefs.map((pref) => pref.layerId)).toEqual([42, 7, 3]);
  expect(
    readKnobConfigReply(
      Uint8Array.from(replyBody(3, 5, [...pbBool(1, false), ...pbUint(2, 0)])),
    ).prefs,
  ).toEqual([]);
});
