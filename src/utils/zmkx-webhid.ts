import {
  createDynamicDriver,
  type DynamicDriver,
  type Exchange,
} from './zmkx-driver';
import {
  INVALID_REPLY,
  REPORT_BYTES,
  REPORT_ID,
  replyBuffer,
  reports,
} from './zmkx-wire';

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

  async function performExchange<T>(
    request: Uint8Array,
    decode: (body: Uint8Array) => T,
    timeoutMs: number,
    progress?: (percent: number) => void,
  ) {
    signal.throwIfAborted();
    const listeners = new AbortController();
    const options = {signal: listeners.signal};
    const timer = setTimeout(
      () => session.abort(new Error('HW-75 Dynamic timed out.')),
      timeoutMs,
    );
    const cancelled = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), options);
    });
    let awaitingReply = false;
    const append = replyBuffer();
    const reply = new Promise<Uint8Array>((resolve, reject) => {
      const receive = (event: HIDInputReportEvent) => {
        try {
          if (
            !awaitingReply ||
            event.device !== device ||
            event.reportId !== REPORT_ID
          ) {
            throw new Error(INVALID_REPLY);
          }
          const body = append(event.data);
          if (body) resolve(body);
        } catch (error) {
          reject(error);
        }
      };
      device.addEventListener('inputreport', receive);
      listeners.signal.addEventListener('abort', () =>
        device.removeEventListener('inputreport', receive),
      );
    });

    async function send() {
      if (!isDynamic(device))
        throw new Error('Invalid HW-75 Dynamic interface.');
      const chunks = Array.from(reports(request));
      for (const [index, chunk] of chunks.entries()) {
        signal.throwIfAborted();
        if (!device.opened) throw new Error('HW-75 Dynamic disconnected.');
        awaitingReply = index === chunks.length - 1;
        await device.sendReport(REPORT_ID, chunk);
        signal.throwIfAborted();
        progress?.(Math.floor(((index + 1) * 100) / chunks.length));
      }
    }

    try {
      // The last send can still be pending when the input event fires.
      const [body] = await Promise.race([
        cancelled,
        Promise.all([reply, send()]),
      ]);
      signal.throwIfAborted();
      return decode(body);
    } catch (error) {
      session.abort(error);
      throw error;
    } finally {
      clearTimeout(timer);
      listeners.abort();
    }
  }

  let active = false;
  const queue: Array<() => void> = [];
  function pump() {
    if (active || !queue.length) return;
    active = true;
    queue.shift()!();
  }
  function next() {
    active = false;
    pump();
  }
  const exchange: Exchange = (request, decode, timeoutMs, progress) => {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      queue.push(() => {
        if (signal.aborted) {
          reject(signal.reason);
          next();
          return;
        }
        performExchange(request, decode, timeoutMs, progress).then(
          (value) => {
            resolve(value);
            next();
          },
          (error) => {
            reject(error);
            next();
          },
        );
      });
      pump();
    });
  };

  return createDynamicDriver({
    device: {
      productName: device.productName,
      vendorId: device.vendorId,
      productId: device.productId,
    },
    exchange,
  });
}
