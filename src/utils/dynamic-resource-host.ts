import {useEffect, useState, useSyncExternalStore} from 'react';
import {dynamicCapabilities} from './dynamic-capabilities';
import {
  createDynamicResource,
  type DynamicResource,
  type ResourceLoader,
} from './dynamic-resource';
import {applyKnobPrefUpdate, mergeKnobPrefUpdate} from './knob-domain';
import {createKnobControl, type KnobControl} from './knob-control';
import {
  applyRgbIndicatorToData,
  applyRgbStatePatch,
  applyRgbStateToData,
  mergeRgbStatePatches,
  withRgbIndicator,
  withRgbState,
  type RgbData,
  type RgbStatePatch,
} from './rgb-domain';
import {createScreenControl, type ScreenControl} from './screen-control';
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

export type {RgbData} from './rgb-domain';

export type HostResource<T> = {
  readonly resource: DynamicResource<T>;
  ensureLoaded(): void;
};

export type ScreenResource = HostResource<ScreenConfig> & {
  readonly updates: WriteQueue<ScreenConfigUpdate, ScreenConfig>;
  readonly control: ScreenControl;
};

export type KnobResource = HostResource<KnobConfig> & {
  readonly prefUpdates: WriteQueue<KnobPrefUpdate, KnobPref>;
  readonly control: KnobControl;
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

  const caps = dynamicCapabilities(driver);
  const hasScreen = caps.screen;
  const hasKnob = caps.knob;
  const hasRgb = caps.rgb;
  const hasRgbIndicator = caps.rgbIndicator;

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
  const screenControl = createScreenControl({
    resource: screenBase.resource,
    updates: screenUpdates,
    screen: {
      setConfig: (update) => driver.screen.setConfig(update),
      setVuStyle: (id, program) => driver.screen.setVuStyle(id, program),
    },
    hasPages: caps.screenPages,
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
    optimistic: (config, patch) => applyKnobPrefUpdate(config, patch),
    confirmed: (config, updated) => mergeKnobPrefUpdate(config, updated),
    errorMessage: 'Cannot update knob preferences.',
  });
  const knobControl = createKnobControl({
    resource: knobBase.resource,
    prefUpdates: knobPrefUpdates,
    knob: {
      setLayout: (layout) => driver.knob.setLayout(layout),
    },
    hasLayout: caps.knobLayout,
  });

  const rgbBase = bindResource<RgbData>({
    signal: hostSignal,
    loader: hasRgb
      ? async (context) => {
          const nextState = await driver.rgb.getState();
          context.setValue((value) => withRgbState(value, nextState));
          if (hasRgbIndicator) {
            const nextIndicator = await driver.rgb.getIndicator();
            context.setValue((value) =>
              withRgbIndicator(value, nextIndicator),
            );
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
    optimistic: (value, patch) => applyRgbStateToData(value, patch),
    confirmed: (value, updated) => withRgbState(value, updated),
    errorMessage: 'Cannot update RGB lighting.',
  });
  const rgbIndicatorWrites = rgbBase.resource.write<RgbIndicator, RgbIndicator>(
    {
      send: (patch) => driver.rgb.setIndicator(patch),
      optimistic: (value, patch) => applyRgbIndicatorToData(value, patch),
      confirmed: (value, updated) => applyRgbIndicatorToData(value, updated),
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
  let controlTail: Promise<void> | undefined;
  function control(command: RgbCommand) {
    const run = () =>
      rgbControlOperation.run(() => driver.rgb.control(command), {
        apply: (value, updated) => {
          rgbStateWrites.invalidate();
          return withRgbState(value, updated);
        },
      });
    const previous = controlTail;
    const result = previous ? previous.then(run, run) : run();
    const tail = result.then(
      () => {
        if (controlTail === tail) controlTail = undefined;
      },
      () => {
        if (controlTail === tail) controlTail = undefined;
      },
    );
    controlTail = tail;
    return result;
  }

  const screen: ScreenResource = {
    ...screenBase,
    updates: screenUpdates,
    control: screenControl,
  };
  const knob: KnobResource = {
    ...knobBase,
    prefUpdates: knobPrefUpdates,
    control: knobControl,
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

const subscribeNoop = () => () => {};
const getUndefinedSnapshot = () => undefined;

function useHostResource<T>(
  resource: DynamicResource<T> | undefined,
  ensureLoaded: (() => void) | undefined,
) {
  useSyncExternalStore(
    resource ? resource.subscribe : subscribeNoop,
    resource ? resource.getSnapshot : getUndefinedSnapshot,
  );
  useEffect(() => {
    ensureLoaded?.();
  }, [ensureLoaded]);
}

export function useScreenConfig(host: DynamicResourceHost): ScreenResource;
export function useScreenConfig(
  host: DynamicResourceHost | undefined,
): ScreenResource | undefined;
export function useScreenConfig(
  host: DynamicResourceHost | undefined,
): ScreenResource | undefined {
  useHostResource(host?.screen.resource, host?.screen.ensureLoaded);
  return host?.screen;
}

export function useKnobConfig(host: DynamicResourceHost): KnobResource;
export function useKnobConfig(
  host: DynamicResourceHost | undefined,
): KnobResource | undefined;
export function useKnobConfig(
  host: DynamicResourceHost | undefined,
): KnobResource | undefined {
  useHostResource(host?.knob.resource, host?.knob.ensureLoaded);
  return host?.knob;
}

export function useScreenControl(host: DynamicResourceHost): ScreenControl;
export function useScreenControl(
  host: DynamicResourceHost | undefined,
): ScreenControl | undefined;
export function useScreenControl(
  host: DynamicResourceHost | undefined,
): ScreenControl | undefined {
  const control = host?.screen.control;
  useSyncExternalStore(
    control ? control.subscribe : subscribeNoop,
    control ? control.getSnapshot : getUndefinedSnapshot,
  );
  return control;
}

export function useKnobControl(host: DynamicResourceHost): KnobControl;
export function useKnobControl(
  host: DynamicResourceHost | undefined,
): KnobControl | undefined;
export function useKnobControl(
  host: DynamicResourceHost | undefined,
): KnobControl | undefined {
  const control = host?.knob.control;
  useSyncExternalStore(
    control ? control.subscribe : subscribeNoop,
    control ? control.getSnapshot : getUndefinedSnapshot,
  );
  return control;
}

export function useRgbData(host: DynamicResourceHost): RgbResource;
export function useRgbData(
  host: DynamicResourceHost | undefined,
): RgbResource | undefined;
export function useRgbData(
  host: DynamicResourceHost | undefined,
): RgbResource | undefined {
  useHostResource(host?.rgb.resource, host?.rgb.ensureLoaded);
  return host?.rgb;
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
