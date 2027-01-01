import {expect, test} from 'bun:test';
import {DynamicFailure} from '../src/utils/dynamic-failure';
import {connectDynamic} from '../src/utils/zmkx-webhid';
import {reports} from '../src/utils/zmkx-wire';
import {pbBool, pbBytes, pbText, replyMessage} from './zmkx-test-helpers';

function collection() {
  const report = {
    reportId: 1,
    items: [{reportSize: 8, reportCount: 63}],
  };
  return {
    usagePage: 0xff14,
    usage: 1,
    inputReports: [report],
    outputReports: [report],
  };
}

function device(options: {opened?: boolean; onOpen?: () => void} = {}) {
  const target = new EventTarget() as EventTarget & {
    vendorId: number;
    productId: number;
    productName: string;
    opened: boolean;
    collections: unknown[];
    open(): Promise<void>;
    close(): Promise<void>;
    sendReport(reportId: number, data: Uint8Array): Promise<void>;
  };
  Object.assign(target, {
    vendorId: 0x1d50,
    productId: 0x615e,
    productName: 'HW-75 Dynamic',
    opened: options.opened ?? false,
    collections: [collection()],
    async open() {
      target.opened = true;
      options.onOpen?.();
    },
    async close() {
      target.opened = false;
    },
    async sendReport() {},
  });
  return target;
}

function hid(devices: unknown[]) {
  const target = new EventTarget() as EventTarget & {
    requestDevice(): Promise<unknown[]>;
    getDevices(): Promise<unknown[]>;
  };
  target.requestDevice = async () => devices;
  target.getDevices = async () => devices;
  return target as unknown as HID;
}

function versionReply() {
  return Uint8Array.from(
    replyMessage(1, 3, [
      ...pbText(1, 'Z'),
      ...pbText(2, 'M'),
      ...pbText(3, 'A'),
      ...pbBytes(4, [...pbBool(1, true)]),
    ]),
  );
}

async function connectedDevice() {
  const target = device();
  const reply = versionReply();
  target.sendReport = async () => {
    const [packet] = [...reports(reply)];
    await Promise.resolve();
    const event = new Event('inputreport') as Event & {
      device: unknown;
      reportId: number;
      data: DataView;
    };
    event.device = target;
    event.reportId = 1;
    event.data = new DataView(
      packet.buffer,
      packet.byteOffset,
      packet.byteLength,
    );
    target.dispatchEvent(event);
  };
  const session = new AbortController();
  const devices = hid([target]);
  const driver = await connectDynamic(devices, session);
  return {target, session, driver, hid: devices};
}

async function rejection(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected promise to reject.');
}

test('connectDynamic throws typed failures for selection problems', async () => {
  const none = await rejection(connectDynamic(hid([]), new AbortController()));
  expect(none).toBeInstanceOf(DynamicFailure);
  expect((none as DynamicFailure).code).toBe('noDeviceSelected');
  expect((none as DynamicFailure).message).toBe('No device selected.');

  const wrongInterface = device();
  wrongInterface.collections = [];
  for (const devices of [
    [device({opened: true})],
    [device(), device()],
    [wrongInterface],
  ]) {
    const error = await rejection(
      connectDynamic(hid(devices), new AbortController()),
    );
    expect(error).toBeInstanceOf(DynamicFailure);
    expect((error as DynamicFailure).code).toBe('selectDevice');
    expect((error as DynamicFailure).message).toBe(
      'Select one available HW-75 Dynamic in normal mode.',
    );
  }
});

test('connectDynamic surfaces invalid interface failures with a typed code', async () => {
  const target = device({
    onOpen() {
      target.collections = [];
    },
  });
  const error = await rejection(
    connectDynamic(hid([target]), new AbortController()),
  );
  expect(error).toBeInstanceOf(DynamicFailure);
  expect((error as DynamicFailure).code).toBe('invalidInterface');
  expect((error as DynamicFailure).message).toBe(
    'Invalid HW-75 Dynamic interface.',
  );
  expect(target.opened).toBe(false);
});

test('connectDynamic throws typed disconnected failures for writes', async () => {
  const {target, session, driver} = await connectedDevice();
  target.opened = false;

  const error = await rejection(driver.rgb.getState());

  expect(error).toBeInstanceOf(DynamicFailure);
  expect((error as DynamicFailure).code).toBe('disconnected');
  expect((error as DynamicFailure).message).toBe('HW-75 Dynamic disconnected.');
  expect(session.signal.aborted).toBe(true);
  expect(session.signal.reason).toBeInstanceOf(DynamicFailure);
  expect((session.signal.reason as DynamicFailure).code).toBe('disconnected');
});

test('connectDynamic aborts with a typed disconnected failure on unplug', async () => {
  const {target, session, hid: devices} = await connectedDevice();
  const event = new Event('disconnect') as Event & {device: unknown};
  event.device = target;
  (devices as unknown as EventTarget).dispatchEvent(event);

  expect(session.signal.aborted).toBe(true);
  expect(session.signal.reason).toBeInstanceOf(DynamicFailure);
  expect((session.signal.reason as DynamicFailure).code).toBe('disconnected');
  expect(session.signal.reason.message).toBe('HW-75 Dynamic disconnected.');
});
