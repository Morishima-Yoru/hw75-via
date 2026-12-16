import {
  checkImageReply,
  imageRequest,
  INVALID_REPLY,
  readVersion,
  replyBuffer,
  REPORT_BYTES,
  REPORT_ID,
  reports,
  VERSION_REQUEST,
} from './zmkx-protocol';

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
    !items ||
    items.reduce(
      (sum, item) => sum + (item.reportSize ?? 0) * (item.reportCount ?? 0),
      0,
    ) ===
      REPORT_BYTES * 8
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

export async function connectDynamic(hid: HID, session: AbortController) {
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

  let busy = false;
  async function exchange<T>(
    request: Uint8Array,
    decode: (body: Uint8Array) => T,
    progress?: (percent: number) => void,
  ) {
    signal.throwIfAborted();
    if (busy) throw new Error('Transfer already in progress.');
    busy = true;
    const listeners = new AbortController();
    const options = {signal: listeners.signal};
    const version = request === VERSION_REQUEST;
    const timer = setTimeout(
      () => session.abort(new Error('HW-75 Dynamic timed out.')),
      version ? 5000 : 20000,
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
      if (version) {
        await device.open();
        if (signal.aborted) close();
      }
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
      busy = false;
    }
  }

  const version = await exchange(VERSION_REQUEST, readVersion);
  return {
    version,
    upload(bits: Uint8Array, progress: (percent: number) => void) {
      const id = crypto.getRandomValues(new Uint32Array(1))[0];
      return exchange(
        imageRequest(id, bits),
        (body) => checkImageReply(body, id),
        progress,
      );
    },
  };
}
