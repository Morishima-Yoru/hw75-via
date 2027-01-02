import {DynamicFailure} from './dynamic-failure';
import {featureLabel} from './zmkx-features';
import {zmkxCodec} from './zmkx-protocol';
import type {
  DynamicFeature,
  DynamicVersion,
  EinkImageOptions,
  EinkState,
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
    options?: EinkImageOptions,
  ): Promise<number>;
  eink: {
    getState(): Promise<EinkState>;
  };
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

  function requireFeature(feature: DynamicFeature) {
    if (!features.has(feature)) {
      throw new DynamicFailure(
        'unsupportedFeature',
        `HW-75 Dynamic does not support ${featureLabel(feature)}.`,
      );
    }
  }

  return {
    device,
    version,
    features,
    rawFeatures,
    supports: (feature) => features.has(feature),
    async upload(bits, progress, options) {
      requireFeature('eink');
      const id = crypto.getRandomValues(new Uint32Array(1))[0];
      return exchange(
        zmkxCodec.image.request(id, bits, options),
        (body) => zmkxCodec.image.checkReply(body, id),
        UPLOAD_TIMEOUT_MS,
        progress,
      );
    },
    eink: {
      async getState() {
        requireFeature('einkReadback');
        return exchange(
          zmkxCodec.image.getStateRequest(),
          zmkxCodec.image.readStateReply,
          COMMAND_TIMEOUT_MS,
        );
      },
    },
    motor: {
      async getState() {
        requireFeature('knob');
        return exchange(
          zmkxCodec.motor.getStateRequest(),
          zmkxCodec.motor.readStateReply,
          COMMAND_TIMEOUT_MS,
        );
      },
    },
    knob: {
      async getConfig() {
        requireFeature('knob');
        return exchange(
          zmkxCodec.knob.getConfigRequest(),
          zmkxCodec.knob.readConfigReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async setDemoConfig(config) {
        requireFeature('knob');
        return exchange(
          zmkxCodec.knob.setDemoConfigRequest(config),
          zmkxCodec.knob.readSetConfigReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async setLayout(layout) {
        requireFeature('knobLayout');
        return exchange(
          zmkxCodec.knob.setLayoutRequest(layout),
          zmkxCodec.knob.readLayoutReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async updatePref(pref) {
        requireFeature('knobPrefs');
        return exchange(
          zmkxCodec.knob.updatePrefRequest(pref),
          zmkxCodec.knob.readPrefReply,
          COMMAND_TIMEOUT_MS,
        );
      },
    },
    rgb: {
      async getState() {
        requireFeature('rgb');
        return exchange(
          zmkxCodec.rgb.getStateRequest(),
          zmkxCodec.rgb.readStateReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async setState(state) {
        requireFeature('rgb');
        return exchange(
          zmkxCodec.rgb.setStateRequest(state),
          zmkxCodec.rgb.readSetStateReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async control(command) {
        requireFeature('rgb');
        return exchange(
          zmkxCodec.rgb.controlRequest(command),
          zmkxCodec.rgb.readControlReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async getIndicator() {
        requireFeature('rgbIndicator');
        return exchange(
          zmkxCodec.rgb.getIndicatorRequest(),
          zmkxCodec.rgb.readIndicatorReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async setIndicator(indicator) {
        requireFeature('rgbIndicator');
        return exchange(
          zmkxCodec.rgb.setIndicatorRequest(indicator),
          zmkxCodec.rgb.readSetIndicatorReply,
          COMMAND_TIMEOUT_MS,
        );
      },
    },
    screen: {
      async getConfig() {
        requireFeature('screen');
        return exchange(
          zmkxCodec.screen.getConfigRequest(),
          zmkxCodec.screen.readConfigReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async setConfig(update) {
        requireFeature('screen');
        return exchange(
          zmkxCodec.screen.setConfigRequest(update),
          zmkxCodec.screen.readSetConfigReply,
          COMMAND_TIMEOUT_MS,
        );
      },
      async setVuStyle(id, program) {
        requireFeature('screenVuStyle');
        return exchange(
          zmkxCodec.screen.setVuStyleRequest(id, program),
          (body) => zmkxCodec.screen.readVuStyleReply(body, id),
          COMMAND_TIMEOUT_MS,
        );
      },
    },
  };
}
