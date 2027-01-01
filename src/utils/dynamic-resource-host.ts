import {useEffect, useState, useSyncExternalStore} from 'react';
import {
  createDynamicResource,
  type DynamicResource,
  type ResourceLoader,
} from './dynamic-resource';
import {applyKnobPrefPatch, mergeKnobPref} from './knob-domain';
import type {
  DynamicDriver,
  KnobConfig,
  KnobPref,
  KnobPrefUpdate,
  RgbIndicator,
  RgbState,
  ScreenConfig,
  ScreenConfigUpdate,
} from './zmkx';
import type {WriteQueue} from './write-queue';

export type RgbData = {
  state?: RgbState;
  indicator?: RgbIndicator;
};

export type HostResource<T> = {
  readonly resource: DynamicResource<T>;
  ensureLoaded(): void;
};

export type ScreenResource = HostResource<ScreenConfig> & {
  readonly updates: WriteQueue<ScreenConfigUpdate, ScreenConfig>;
};

export type KnobResource = HostResource<KnobConfig> & {
  readonly prefUpdates: WriteQueue<KnobPrefUpdate, KnobPref>;
};

export type RgbResource = HostResource<RgbData> & {
  readonly stateWrites: WriteQueue<RgbState, RgbState>;
  readonly indicatorWrites: WriteQueue<RgbIndicator, RgbIndicator>;
};

export type DynamicResourceHost = {
  readonly driver: DynamicDriver;
  readonly signal: AbortSignal;
  readonly screen: ScreenResource;
  readonly knob: KnobResource;
  readonly rgb: RgbResource;
  dispose(): void;
};

export type CreateDynamicResourceHostOptions = {
  driver: DynamicDriver;
  signal: AbortSignal;
};

function bindResource<T>({
  signal,
  loader,
  loadError,
}: {
  signal: AbortSignal;
  loader?: ResourceLoader<T>;
  loadError: string;
}): HostResource<T> {
  const resource = createDynamicResource<T>({
    signal,
    initialLoading: loader !== undefined,
  });
  let started = false;
  let failed = false;

  return {
    resource,
    ensureLoaded() {
      if (!resource.isActive()) return;
      if (started && !failed) return;
      started = true;
      failed = false;
      void resource.load(loader, loadError).then(() => {
        failed = resource.isActive() && resource.error !== '';
      });
    },
  };
}

function mergeKnobConfigPref(
  config: KnobConfig | undefined,
  updated: KnobPref,
): KnobConfig | undefined {
  if (!config) return config;
  return {
    ...config,
    prefs: config.prefs.map((pref) =>
      pref.layerId === updated.layerId ? mergeKnobPref(pref, updated) : pref,
    ),
  };
}

function applyKnobConfigPref(
  config: KnobConfig | undefined,
  patch: KnobPrefUpdate,
): KnobConfig | undefined {
  if (!config) return config;
  return {
    ...config,
    prefs: config.prefs.map((pref) =>
      pref.layerId === patch.layerId ? applyKnobPrefPatch(pref, patch) : pref,
    ),
  };
}

export function createDynamicResourceHost({
  driver,
  signal,
}: CreateDynamicResourceHostOptions): DynamicResourceHost {
  const controller = new AbortController();
  const forwardAbort = () => controller.abort(signal.reason);
  if (signal.aborted) {
    controller.abort(signal.reason);
  } else {
    signal.addEventListener('abort', forwardAbort, {once: true});
  }
  const hostSignal = controller.signal;

  const hasScreen = driver.supports('screen');
  const hasKnob = driver.supports('knob');
  const hasRgb = driver.supports('rgb');
  const hasRgbIndicator = driver.supports('rgbIndicator');

  const screenBase = bindResource<ScreenConfig>({
    signal: hostSignal,
    loader: hasScreen ? () => driver.screen.getConfig() : undefined,
    loadError: 'Cannot read screen settings.',
  });
  const screenUpdates = screenBase.resource.write<
    ScreenConfigUpdate,
    ScreenConfig
  >({
    send: (update) => driver.screen.setConfig(update),
    clearError: true,
    errorMessage: 'Cannot update screen settings.',
  });

  const knobBase = bindResource<KnobConfig>({
    signal: hostSignal,
    loader: hasKnob ? () => driver.knob.getConfig() : undefined,
    loadError: 'Cannot read knob configuration.',
  });
  const knobPrefUpdates = knobBase.resource.write<KnobPrefUpdate, KnobPref>({
    send: (patch) => driver.knob.updatePref(patch),
    shouldFlushBefore: (pending, next) => pending.layerId !== next.layerId,
    optimistic: applyKnobConfigPref,
    confirmed: mergeKnobConfigPref,
    errorMessage: 'Cannot update knob preferences.',
  });

  const rgbBase = bindResource<RgbData>({
    signal: hostSignal,
    loader: hasRgb
      ? async (context) => {
          const nextState = await driver.rgb.getState();
          context.setValue((value) => ({...(value ?? {}), state: nextState}));
          if (hasRgbIndicator) {
            const nextIndicator = await driver.rgb.getIndicator();
            context.setValue((value) => ({
              ...(value ?? {}),
              indicator: nextIndicator,
            }));
          }
        }
      : undefined,
    loadError: 'Cannot read RGB lighting.',
  });
  const rgbStateWrites = rgbBase.resource.write<RgbState, RgbState>({
    send: (next) => driver.rgb.setState(next),
    merge: (_pending, next) => next,
    optimistic: (value, next) => ({...(value ?? {}), state: next}),
    confirmed: (value, updated) => ({...(value ?? {}), state: updated}),
    errorMessage: 'Cannot update RGB lighting.',
  });
  const rgbIndicatorWrites = rgbBase.resource.write<
    RgbIndicator,
    RgbIndicator
  >({
    send: (patch) => driver.rgb.setIndicator(patch),
    optimistic: (value, patch) => ({
      ...(value ?? {}),
      indicator: {...value?.indicator, ...patch},
    }),
    confirmed: (value, updated) => ({
      ...(value ?? {}),
      indicator: updated,
    }),
    errorMessage: 'Cannot update RGB indicator.',
  });

  const screen: ScreenResource = {
    ...screenBase,
    updates: screenUpdates,
  };
  const knob: KnobResource = {
    ...knobBase,
    prefUpdates: knobPrefUpdates,
  };
  const rgb: RgbResource = {
    ...rgbBase,
    stateWrites: rgbStateWrites,
    indicatorWrites: rgbIndicatorWrites,
  };

  const resources = [screenBase.resource, knobBase.resource, rgbBase.resource];
  const queues = [
    screenUpdates,
    knobPrefUpdates,
    rgbStateWrites,
    rgbIndicatorWrites,
  ];
  let disposed = false;

  return {
    driver,
    signal: hostSignal,
    screen,
    knob,
    rgb,
    dispose() {
      if (disposed) return;
      disposed = true;
      signal.removeEventListener('abort', forwardAbort);
      for (const queue of queues) queue.flush();
      controller.abort();
      for (const resource of resources) resource.stop();
    },
  };
}

function useHostResource<T>(
  resource: DynamicResource<T>,
  ensureLoaded: () => void,
) {
  useSyncExternalStore(resource.subscribe, resource.getSnapshot);
  useEffect(() => {
    ensureLoaded();
  }, [ensureLoaded]);
}

export function useScreenConfig(host: DynamicResourceHost): ScreenResource {
  useHostResource(host.screen.resource, host.screen.ensureLoaded);
  return host.screen;
}

export function useKnobConfig(host: DynamicResourceHost): KnobResource {
  useHostResource(host.knob.resource, host.knob.ensureLoaded);
  return host.knob;
}

export function useRgbData(host: DynamicResourceHost): RgbResource {
  useHostResource(host.rgb.resource, host.rgb.ensureLoaded);
  return host.rgb;
}

type HostEntry = {
  driver: DynamicDriver;
  signal: AbortSignal;
  host: DynamicResourceHost;
};

export function useDynamicResourceHost(
  driver: DynamicDriver | undefined,
  signal: AbortSignal | undefined,
): DynamicResourceHost | undefined {
  const [entry, setEntry] = useState<HostEntry | undefined>(undefined);

  useEffect(() => {
    if (!driver || !signal) {
      setEntry(undefined);
      return;
    }
    const next: HostEntry = {
      driver,
      signal,
      host: createDynamicResourceHost({driver, signal}),
    };
    setEntry(next);
    return () => {
      next.host.dispose();
    };
  }, [driver, signal]);

  return entry && entry.driver === driver && entry.signal === signal
    ? entry.host
    : undefined;
}
