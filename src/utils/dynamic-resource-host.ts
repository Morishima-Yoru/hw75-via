import {useEffect, useState, useSyncExternalStore} from 'react';
import {
  createDynamicResource,
  type DynamicResource,
  type ResourceLoader,
} from './dynamic-resource';
import {applyKnobPrefPatch, mergeKnobPref} from './knob-domain';
import {
  applyRgbIndicatorPatch,
  applyRgbStatePatch,
  type RgbStatePatch,
} from './rgb-domain';
import {createScreenSync, type ScreenSyncOptions} from './screen-sync';
import type {
  DynamicDriver,
  KnobConfig,
  KnobPref,
  KnobPrefUpdate,
  RgbCommand,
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
  readonly stateWrites: WriteQueue<RgbStatePatch, RgbState>;
  readonly indicatorWrites: WriteQueue<RgbIndicator, RgbIndicator>;
  applyState(patch: RgbStatePatch): void;
  applyIndicator(patch: RgbIndicator, immediate?: boolean): void;
  control(command: RgbCommand): Promise<RgbState | undefined>;
};

export type DynamicResourceHost = {
  readonly screen: ScreenResource;
  readonly knob: KnobResource;
  readonly rgb: RgbResource;
  dispose(): void;
};

export type ScreenSyncConfig = Pick<
  ScreenSyncOptions,
  'intervalMs' | 'scheduler' | 'visibility'
>;

export type CreateDynamicResourceHostOptions = {
  driver: DynamicDriver;
  signal: AbortSignal;
  screenSync?: ScreenSyncConfig;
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

  return {
    resource,
    ensureLoaded() {
      if (started || !resource.isActive()) return;
      started = true;
      void resource.load(loader, loadError);
    },
  };
}

function updateKnobConfigPref(
  config: KnobConfig | undefined,
  layerId: number,
  update: (pref: KnobPref) => KnobPref,
): KnobConfig | undefined {
  if (!config) return config;
  return {
    ...config,
    prefs: config.prefs.map((pref) =>
      pref.layerId === layerId ? update(pref) : pref,
    ),
  };
}

function mergeRgbStatePatches(
  pending: RgbStatePatch | undefined,
  next: RgbStatePatch,
): RgbStatePatch {
  if (!pending) return next;
  const color =
    pending.color !== undefined || next.color !== undefined
      ? {...pending.color, ...next.color}
      : undefined;
  return {
    ...pending,
    ...next,
    ...(color !== undefined ? {color} : {}),
  };
}

export function createDynamicResourceHost({
  driver,
  signal,
  screenSync: screenSyncConfig,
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
  const screenRefresh =
    hasScreen && !hostSignal.aborted
      ? createScreenSync({
          ...screenSyncConfig,
          read: () =>
            screenUpdates.runExclusive(() => driver.screen.getConfig()),
          isBusy: () =>
            screenBase.resource.loading ||
            !screenBase.resource.isActive() ||
            screenUpdates.busy,
          onConfig: (config) => {
            if (!screenBase.resource.isActive()) return;
            screenBase.resource.setValue(config);
          },
          // Refresh errors stay silent like the old operation-local sink.
          onError: () => {},
        })
      : undefined;
  const stopScreenRefresh = () => screenRefresh?.stop();
  if (screenRefresh) {
    hostSignal.addEventListener('abort', stopScreenRefresh, {once: true});
    screenRefresh.start();
  }

  const knobBase = bindResource<KnobConfig>({
    signal: hostSignal,
    loader: hasKnob ? () => driver.knob.getConfig() : undefined,
    loadError: 'Cannot read knob configuration.',
  });
  const knobPrefUpdates = knobBase.resource.write<KnobPrefUpdate, KnobPref>({
    send: (patch) => driver.knob.updatePref(patch),
    key: (patch) => patch.layerId,
    shouldFlushBefore: (pending, next) => pending.layerId !== next.layerId,
    optimistic: (config, patch) =>
      updateKnobConfigPref(config, patch.layerId, (pref) =>
        applyKnobPrefPatch(pref, patch),
      ),
    confirmed: (config, updated) =>
      updateKnobConfigPref(config, updated.layerId, (pref) =>
        mergeKnobPref(pref, updated),
      ),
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
  const rgbStateWrites = rgbBase.resource.write<RgbStatePatch, RgbState>({
    send: (patch) =>
      driver.rgb.setState(
        applyRgbStatePatch(rgbBase.resource.value?.state, patch),
      ),
    merge: mergeRgbStatePatches,
    optimistic: (value, patch) => ({
      ...(value ?? {}),
      state: applyRgbStatePatch(value?.state, patch),
    }),
    confirmed: (value, updated) => ({...(value ?? {}), state: updated}),
    errorMessage: 'Cannot update RGB lighting.',
  });
  const rgbIndicatorWrites = rgbBase.resource.write<RgbIndicator, RgbIndicator>(
    {
      send: (patch) => driver.rgb.setIndicator(patch),
      optimistic: (value, patch) => ({
        ...(value ?? {}),
        indicator: applyRgbIndicatorPatch(value?.indicator, patch),
      }),
      confirmed: (value, updated) => ({
        ...(value ?? {}),
        indicator: applyRgbIndicatorPatch(value?.indicator, updated),
      }),
      errorMessage: 'Cannot update RGB indicator.',
    },
  );
  const rgbControlOperation = rgbBase.resource.operation({
    queue: rgbStateWrites,
    errorMessage: 'Cannot control RGB lighting.',
  });
  function applyState(patch: RgbStatePatch) {
    rgbStateWrites.queue(patch);
  }
  function applyIndicator(patch: RgbIndicator, immediate = false) {
    rgbIndicatorWrites.queue(patch, immediate);
  }
  function control(command: RgbCommand) {
    return rgbControlOperation.run(() => driver.rgb.control(command), {
      apply: (value, updated) => {
        rgbStateWrites.invalidate();
        return {...(value ?? {}), state: updated};
      },
    });
  }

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
    applyState,
    applyIndicator,
    control,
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
    screen,
    knob,
    rgb,
    dispose() {
      if (disposed) return;
      disposed = true;
      stopScreenRefresh();
      signal.removeEventListener('abort', forwardAbort);
      hostSignal.removeEventListener('abort', stopScreenRefresh);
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
