import {expect, test} from 'bun:test';
import {HID} from '../src/shims/node-hid';

class FakeHIDDevice extends EventTarget {
  vendorId = 0x1337;
  productId = 0x0113;
  productName = 'HelloWorld75';
  collections = [{usage: 0x61, usagePage: 0xff60}];
  opened = false;
  inputReportListeners = 0;

  addEventListener(type: string, listener: any, options?: any) {
    if (type === 'inputreport') {
      this.inputReportListeners++;
    }
    super.addEventListener(type, listener, options);
  }

  async open() {
    this.opened = true;
  }

  async close() {
    this.opened = false;
  }

  async sendReport(_reportId: number, data: Uint8Array) {
    const response = new DataView(new Uint8Array(data).buffer);
    const event = new Event('inputreport') as any;
    event.data = response;
    this.dispatchEvent(event);
  }
}

async function send(hid: any, bytes: number[]) {
  await hid.write([0, ...bytes]);
  return Array.from(await hid.readP());
}

test('reopening a HID device keeps one response listener', async () => {
  const device = new FakeHIDDevice();
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      hid: {
        getDevices: async () => [device],
        addEventListener: () => {},
      },
    },
  });

  const [recognised] = await HID.devices();
  const hid = new HID.HID(recognised.path);
  await hid.openPromise;

  await device.close();
  const first = await send(hid, [0x12, 4, 0, 28]);
  const second = await send(hid, [0x12, 4, 1, 28]);

  expect(device.inputReportListeners).toBe(1);
  expect(first.slice(0, 4)).toEqual([0x12, 4, 0, 28]);
  expect(second.slice(0, 4)).toEqual([0x12, 4, 1, 28]);
});
