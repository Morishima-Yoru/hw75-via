import type {
  DynamicFeature,
  DynamicVersion,
  KnobConfig,
  KnobDemoConfig,
  KnobLayout,
  KnobPref,
  KnobPrefUpdate,
  MotorState,
  RgbCommand,
  RgbIndicator,
  RgbState,
  ScreenConfig,
  ScreenConfigUpdate,
  ScreenLanguage,
  ScreenPage,
} from './zmkx-protocol';

export type {
  ControlMode,
  DynamicFeature,
  DynamicVersion,
  KnobConfig,
  KnobDemoConfig,
  KnobFunctionKind,
  KnobLayout,
  KnobMode,
  KnobPref,
  KnobPrefUpdate,
  MotorState,
  RgbColor,
  RgbCommand,
  RgbEffect,
  RgbIndicator,
  RgbState,
  ScreenConfig,
  ScreenConfigUpdate,
  ScreenLanguage,
  ScreenPage,
} from './zmkx-protocol';
import {
  checkImageReply,
  getKnobConfigRequest,
  getMotorStateRequest,
  getRgbIndicatorRequest,
  getRgbStateRequest,
  getScreenConfigRequest,
  imageRequest,
  INVALID_REPLY,
  readKnobConfigReply,
  readKnobLayoutReply,
  readKnobPrefReply,
  readKnobSetConfigReply,
  readMotorStateReply,
  readRgbControlReply,
  readRgbIndicatorReply,
  readRgbSetIndicatorReply,
  readRgbSetStateReply,
  readRgbStateReply,
  readScreenConfigReply,
  readScreenSetConfigReply,
  readVersion,
  readVuStyleReply,
  replyBuffer,
  REPORT_BYTES,
  REPORT_ID,
  reports,
  rgbControlRequest,
  setKnobConfigRequest,
  setKnobLayoutRequest,
  setRgbIndicatorRequest,
  setRgbStateRequest,
  setScreenConfigRequest,
  setVuStyleRequest,
  updateKnobPrefRequest,
  VERSION_REQUEST,
} from './zmkx-protocol';

export {KNOB_FUNCTION_KINDS} from './zmkx-protocol';

const COMMAND_TIMEOUT_MS = 5000;
const UPLOAD_TIMEOUT_MS = 20000;

export type DynamicDriver = {
  readonly device: {
    readonly productName?: string;
    readonly vendorId: number;
    readonly productId: number;
  };
  readonly version: DynamicVersion;
  readonly features: ReadonlySet<DynamicFeature>;
  readonly rawFeatures: ReadonlySet<number>;
  supports(feature: DynamicFeature): boolean;
  upload(
    bits: Uint8Array,
    progress?: (percent: number) => void,
  ): Promise<number>;
  motor: {
    getState(): Promise<MotorState>;
  };
  knob: {
    getConfig(): Promise<KnobConfig>;
    setDemoConfig(config: KnobDemoConfig): Promise<KnobConfig>;
    setLayout(layout: KnobLayout): Promise<KnobConfig>;
    updatePref(pref: KnobPrefUpdate): Promise<KnobPref>;
  };
  rgb: {
    getState(): Promise<RgbState>;
    setState(state: RgbState): Promise<RgbState>;
    control(command: RgbCommand): Promise<RgbState>;
    getIndicator(): Promise<RgbIndicator>;
    setIndicator(indicator: RgbIndicator): Promise<RgbIndicator>;
  };
  screen: {
    getConfig(): Promise<ScreenConfig>;
    setConfig(update: ScreenConfigUpdate): Promise<ScreenConfig>;
    setVuStyle(id: number, program: Uint8Array): Promise<number>;
  };
};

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
  function exchange<T>(
    request: Uint8Array,
    decode: (body: Uint8Array) => T,
    timeoutMs: number,
    progress?: (percent: number) => void,
  ): Promise<T> {
    signal.throwIfAborted();
    return new Promise<T>((resolve, reject) => {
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
  }

  const info = await exchange(VERSION_REQUEST, readVersion, COMMAND_TIMEOUT_MS);
  const version: DynamicVersion = {
    zephyr: info.zephyr,
    zmk: info.zmk,
    app: info.app,
  };
  const features = new Set(info.features);
  const rawFeatures = new Set(info.rawFeatures);

  function requireFeature(feature: DynamicFeature, label: string) {
    if (!features.has(feature)) {
      throw new Error(`HW-75 Dynamic does not support ${label}.`);
    }
  }

  return {
    device: {
      productName: device.productName,
      vendorId: device.vendorId,
      productId: device.productId,
    },
    version,
    features,
    rawFeatures,
    supports: (feature) => features.has(feature),
    async upload(bits, progress) {
      requireFeature('eink', 'E-Ink upload');
      const id = crypto.getRandomValues(new Uint32Array(1))[0];
      return exchange(
        imageRequest(id, bits),
        (body) => checkImageReply(body, id),
        UPLOAD_TIMEOUT_MS,
        progress,
      );
    },
    motor: {
      async getState() {
        requireFeature('knob', 'knob motor telemetry');
        return exchange(
          getMotorStateRequest(),
          readMotorStateReply,
          COMMAND_TIMEOUT_MS,
        );
      },
    },
    knob: {
      async getConfig() {
        requireFeature('knob', 'knob configuration');
        return exchange(
          getKnobConfigRequest(),
          readKnobConfigReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async setDemoConfig(config) {
        requireFeature('knob', 'knob configuration');
        return exchange(
          setKnobConfigRequest(config),
          readKnobSetConfigReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async setLayout(layout) {
        requireFeature('knobLayout', 'knob layout');
        return exchange(
          setKnobLayoutRequest(layout),
          readKnobLayoutReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async updatePref(pref) {
        requireFeature('knobPrefs', 'knob preferences');
        return exchange(
          updateKnobPrefRequest(pref),
          readKnobPrefReply,
          COMMAND_TIMEOUT_MS,
        );
      },
    },
    rgb: {
      async getState() {
        requireFeature('rgb', 'RGB state');
        return exchange(
          getRgbStateRequest(),
          readRgbStateReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async setState(state) {
        requireFeature('rgb', 'RGB state');
        return exchange(
          setRgbStateRequest(state),
          readRgbSetStateReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async control(command) {
        requireFeature('rgb', 'RGB control');
        return exchange(
          rgbControlRequest(command),
          readRgbControlReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async getIndicator() {
        requireFeature('rgbIndicator', 'RGB indicator');
        return exchange(
          getRgbIndicatorRequest(),
          readRgbIndicatorReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async setIndicator(indicator) {
        requireFeature('rgbIndicator', 'RGB indicator');
        return exchange(
          setRgbIndicatorRequest(indicator),
          readRgbSetIndicatorReply,
          COMMAND_TIMEOUT_MS,
        );
      },
    },
    screen: {
      async getConfig() {
        requireFeature('screen', 'screen settings');
        return exchange(
          getScreenConfigRequest(),
          readScreenConfigReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async setConfig(update) {
        requireFeature('screen', 'screen settings');
        return exchange(
          setScreenConfigRequest(update),
          readScreenSetConfigReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async setVuStyle(id, program) {
        requireFeature('screenVuStyle', 'VU styles');
        return exchange(
          setVuStyleRequest(id, program),
          (body) => readVuStyleReply(body, id),
          COMMAND_TIMEOUT_MS,
        );
      },
    },
  };
}
