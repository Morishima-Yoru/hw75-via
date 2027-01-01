import {createExchangeChannel, type ExchangePort} from './zmkx-channel';
import {createDynamicDriver, type DynamicDriver} from './zmkx-driver';
import {REPORT_BYTES, REPORT_ID} from './zmkx-wire';

const filter = {
  vendorId: 0x1d50,
  productId: 0x615e,
  usagePage: 0xff14,
  usage: 1,
};

function validReport(list?: HIDReportInfo[]) {
  if (list?.length !== 1 || list[0].reportId !== REPORT_ID) return false;
  const items = list[0].items;
  return (
    items?.length === 1 &&
    items[0].reportSize === 8 &&
    items[0].reportCount === REPORT_BYTES
  );
}

function isDynamic(device: HIDDevice) {
  const [collection] = device.collections;
  return (
    device.vendorId === filter.vendorId &&
    device.productId === filter.productId &&
    device.collections.length === 1 &&
    collection.usagePage === filter.usagePage &&
    collection.usage === filter.usage &&
    validReport(collection.inputReports) &&
    validReport(collection.outputReports)
  );
}

export async function connectDynamic(
  hid: HID,
  session: AbortController,
): Promise<DynamicDriver> {
  const {signal} = session;
  signal.throwIfAborted();
  const devices = await hid.requestDevice({filters: [filter]});
  signal.throwIfAborted();
  if (!devices.length) throw new Error('No device selected.');
  const matches = devices.filter(isDynamic);
  const [device] = matches;
  if (matches.length !== 1 || device.opened) {
    throw new Error('Select one available HW-75 Dynamic in normal mode.');
  }
  return openDynamic(hid, device, session);
}

export async function connectGrantedDynamic(
  hid: HID,
  session: AbortController,
): Promise<DynamicDriver | undefined> {
  const {signal} = session;
  signal.throwIfAborted();
  const devices = await hid.getDevices();
  signal.throwIfAborted();
  const device = devices.find(
    (candidate) => !candidate.opened && isDynamic(candidate),
  );
  if (!device) return undefined;
  return openDynamic(hid, device, session);
}

async function openDynamic(
  hid: HID,
  device: HIDDevice,
  session: AbortController,
): Promise<DynamicDriver> {
  const {signal} = session;
  signal.throwIfAborted();

  const close = () => {
    if (device.opened) {
      device
        .close()
        .catch((error) => console.warn('Cannot close Dynamic', error));
    }
  };
  const disconnect = (event: HIDConnectionEvent) => {
    if (event.device === device)
      session.abort(new Error('HW-75 Dynamic disconnected.'));
  };
  hid.addEventListener('disconnect', disconnect);
  signal.addEventListener(
    'abort',
    () => {
      hid.removeEventListener('disconnect', disconnect);
      close();
    },
    {once: true},
  );

  try {
    await device.open();
    if (signal.aborted) {
      close();
      throw signal.reason;
    }
  } catch (error) {
    if (!signal.aborted) session.abort(error);
    throw error;
  }

  const port: ExchangePort = {
    check() {
      if (!isDynamic(device))
        throw new Error('Invalid HW-75 Dynamic interface.');
    },
    async write(chunk) {
      if (!device.opened) throw new Error('HW-75 Dynamic disconnected.');
      await device.sendReport(REPORT_ID, chunk);
    },
    subscribe(onReport) {
      const receive = (event: HIDInputReportEvent) => {
        if (event.device === device && event.reportId === REPORT_ID) {
          onReport(event.data);
        } else {
          onReport(null);
        }
      };
      device.addEventListener('inputreport', receive);
      return () => device.removeEventListener('inputreport', receive);
    },
  };

  return createDynamicDriver({
    device: {
      productName: device.productName,
      vendorId: device.vendorId,
      productId: device.productId,
    },
    exchange: createExchangeChannel(port, session),
  });
}
