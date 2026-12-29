import {zmkxCodec} from './zmkx-protocol';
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
} from './zmkx-types';

const COMMAND_TIMEOUT_MS = 5000;
const UPLOAD_TIMEOUT_MS = 20000;

export type Exchange = <T>(
  request: Uint8Array,
  decode: (body: Uint8Array) => T,
  timeoutMs: number,
  progress?: (percent: number) => void,
) => Promise<T>;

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

export type DynamicLink = {
  device: DynamicDriver['device'];
  exchange: Exchange;
};

export async function createDynamicDriver({
  device,
  exchange,
}: DynamicLink): Promise<DynamicDriver> {
  const info = await exchange(
    zmkxCodec.device.request,
    zmkxCodec.device.read,
    COMMAND_TIMEOUT_MS,
  );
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
    device,
    version,
    features,
    rawFeatures,
    supports: (feature) => features.has(feature),
    async upload(bits, progress) {
      requireFeature('eink', 'E-Ink upload');
      const id = crypto.getRandomValues(new Uint32Array(1))[0];
      return exchange(
        zmkxCodec.image.request(id, bits),
        (body) => zmkxCodec.image.checkReply(body, id),
        UPLOAD_TIMEOUT_MS,
        progress,
      );
    },
    motor: {
      async getState() {
        requireFeature('knob', 'knob motor telemetry');
        return exchange(
          zmkxCodec.motor.getStateRequest(),
          zmkxCodec.motor.readStateReply,
          COMMAND_TIMEOUT_MS,
        );
      },
    },
    knob: {
      async getConfig() {
        requireFeature('knob', 'knob configuration');
        return exchange(
          zmkxCodec.knob.getConfigRequest(),
          zmkxCodec.knob.readConfigReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async setDemoConfig(config) {
        requireFeature('knob', 'knob configuration');
        return exchange(
          zmkxCodec.knob.setDemoConfigRequest(config),
          zmkxCodec.knob.readSetConfigReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async setLayout(layout) {
        requireFeature('knobLayout', 'knob layout');
        return exchange(
          zmkxCodec.knob.setLayoutRequest(layout),
          zmkxCodec.knob.readLayoutReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async updatePref(pref) {
        requireFeature('knobPrefs', 'knob preferences');
        return exchange(
          zmkxCodec.knob.updatePrefRequest(pref),
          zmkxCodec.knob.readPrefReply,
          COMMAND_TIMEOUT_MS,
        );
      },
    },
    rgb: {
      async getState() {
        requireFeature('rgb', 'RGB state');
        return exchange(
          zmkxCodec.rgb.getStateRequest(),
          zmkxCodec.rgb.readStateReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async setState(state) {
        requireFeature('rgb', 'RGB state');
        return exchange(
          zmkxCodec.rgb.setStateRequest(state),
          zmkxCodec.rgb.readSetStateReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async control(command) {
        requireFeature('rgb', 'RGB control');
        return exchange(
          zmkxCodec.rgb.controlRequest(command),
          zmkxCodec.rgb.readControlReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async getIndicator() {
        requireFeature('rgbIndicator', 'RGB indicator');
        return exchange(
          zmkxCodec.rgb.getIndicatorRequest(),
          zmkxCodec.rgb.readIndicatorReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async setIndicator(indicator) {
        requireFeature('rgbIndicator', 'RGB indicator');
        return exchange(
          zmkxCodec.rgb.setIndicatorRequest(indicator),
          zmkxCodec.rgb.readSetIndicatorReply,
          COMMAND_TIMEOUT_MS,
        );
      },
    },
    screen: {
      async getConfig() {
        requireFeature('screen', 'screen settings');
        return exchange(
          zmkxCodec.screen.getConfigRequest(),
          zmkxCodec.screen.readConfigReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async setConfig(update) {
        requireFeature('screen', 'screen settings');
        return exchange(
          zmkxCodec.screen.setConfigRequest(update),
          zmkxCodec.screen.readSetConfigReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async setVuStyle(id, program) {
        requireFeature('screenVuStyle', 'VU styles');
        return exchange(
          zmkxCodec.screen.setVuStyleRequest(id, program),
          (body) => zmkxCodec.screen.readVuStyleReply(body, id),
          COMMAND_TIMEOUT_MS,
        );
      },
    },
  };
}
