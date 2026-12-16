import {expect, spyOn, test} from 'bun:test';
import {loadImage, monochrome} from './eink-image';
import {connectDynamic} from './zmkx';
import {
  checkImageReply,
  imageRequest,
  readVersion,
  replyBuffer,
  reports,
} from './zmkx-protocol';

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

function fakeHid() {
  const session = new AbortController();
  const sent = [];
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
      if (sent.length === 1) respond(version);
    },
  });
  const hid = Object.assign(new EventTarget(), {
    requestDevice: async () => [device],
  });
  function respond(payload, reportId = 1) {
    device.dispatchEvent(
      Object.assign(new Event('inputreport'), {
        device,
        reportId,
        data: packet(payload),
      }),
    );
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

test('rejects ambiguous, incorrect or absent devices before opening a handle', async () => {
  for (const change of [
    ({collection}) => (collection.usage = 2),
    ({collection}) => (collection.usagePage = 0xff60),
    ({collection}) => (collection.outputReports = [{reportId: 2}]),
    ({collection}) => (collection.inputReports[0].items[0].reportCount = 32),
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
    [version.with(-1, 0), 1],
    [version, 2],
    [version.with(2, 7), 1],
  ]) {
    const {device, hid, session, respond} = fakeHid();
    device.sendReport = async () => respond(payload, reportId);
    await expect(connectDynamic(hid, session)).rejects.toThrow();
    expect(device.opened).toBe(false);
  }
});

test('only VERSION until explicit upload; matching ID required for completion', async () => {
  const {hid, session, device, sent, respond} = fakeHid();
  const dynamic = await connectDynamic(hid, session);
  expect(dynamic.version).toEqual({zephyr: 'Z', zmk: 'M', app: 'A'});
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
