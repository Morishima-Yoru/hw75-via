import {dynamicCapabilities} from './dynamic-capabilities';
import {
  DYNAMIC_FAILURE_MESSAGES,
  DynamicFailure,
  isDynamicFailure,
  type DynamicFailureCode,
} from './dynamic-failure';
import type {DynamicDriver} from './zmkx-driver';
import {connectDynamic, connectGrantedDynamic} from './zmkx-webhid';

const SESSION_ERROR_CODES = [
  'noDeviceSelected',
  'selectDevice',
  'disconnected',
  'timedOut',
  'invalidInterface',
  'invalidReply',
  'transferStopped',
  'webHidFailed',
] as const satisfies readonly Exclude<
  DynamicFailureCode,
  'unsupportedFeature'
>[];

export type DynamicErrorCode = (typeof SESSION_ERROR_CODES)[number];

export const DYNAMIC_ERROR_MESSAGES = Object.fromEntries(
  SESSION_ERROR_CODES.map((code) => [code, DYNAMIC_FAILURE_MESSAGES[code]]),
) as Record<DynamicErrorCode, string>;

export type ClassifiedFailure =
  {readonly code: DynamicErrorCode} | {readonly message: string};

function isDynamicErrorCode(code: string): code is DynamicErrorCode {
  return Object.prototype.hasOwnProperty.call(DYNAMIC_ERROR_MESSAGES, code);
}

export function classifyDynamicFailure(
  reason: unknown,
): ClassifiedFailure | undefined {
  if (isDynamicFailure(reason)) {
    return isDynamicErrorCode(reason.code)
      ? {code: reason.code}
      : {message: reason.message};
  }
  const failure = reason as
    {name?: unknown; message?: unknown} | null | undefined;
  if (failure?.name === 'AbortError') return undefined;
  if (failure?.name === 'NotFoundError') return {code: 'noDeviceSelected'};
  if (failure?.name === 'Error' && typeof failure.message === 'string') {
    return {message: failure.message};
  }
  return {code: 'webHidFailed'};
}

export function dynamicErrorMessage(failure: ClassifiedFailure): string {
  return 'code' in failure
    ? DYNAMIC_ERROR_MESSAGES[failure.code]
    : failure.message;
}

export type DynamicTab =
  'eink' | 'rgb' | 'knob' | 'demo' | 'screen' | 'settings' | 'device';

export function dynamicTabs(
  driver: Pick<DynamicDriver, 'supports'>,
): DynamicTab[] {
  const caps = dynamicCapabilities(driver);
  const tabs: DynamicTab[] = [];
  if (caps.eink) tabs.push('eink');
  if (caps.rgb) tabs.push('rgb');
  if (caps.knob) tabs.push('knob', 'demo');
  if (caps.screen) tabs.push('screen', 'settings');
  tabs.push('device');
  return tabs;
}

export function resolveDynamicTab(
  available: readonly DynamicTab[],
  requested: string,
): DynamicTab {
  if (available.includes(requested as DynamicTab)) {
    return requested as DynamicTab;
  }
  return available[0] ?? 'device';
}

export type DynamicConnectPort = {
  readonly available: boolean;
  connect(session: AbortController): Promise<DynamicDriver>;
  connectGranted(session: AbortController): Promise<DynamicDriver | undefined>;
};

export function createWebHidPort(hid: HID | undefined): DynamicConnectPort {
  return {
    available: hid !== undefined,
    connect: (session) =>
      hid
        ? connectDynamic(hid, session)
        : Promise.reject(new DynamicFailure('webHidFailed')),
    connectGranted: (session) =>
      hid
        ? connectGrantedDynamic(hid, session)
        : Promise.reject(new DynamicFailure('webHidFailed')),
  };
}

export type DynamicSessionStatus =
  'idle' | 'connecting' | 'connected' | 'error';

export type DynamicSessionState = {
  readonly status: DynamicSessionStatus;
  readonly available: boolean;
  readonly busy: boolean;
  readonly driver?: DynamicDriver;
  readonly signal?: AbortSignal;
  readonly error?: string;
};

export type DynamicActivityRelease = () => void;

export type DynamicSession = {
  getState(): DynamicSessionState;
  subscribe(listener: () => void): () => void;
  connect(granted?: boolean): Promise<void>;
  autoConnect(): Promise<void> | undefined;
  disconnect(): void;
  beginActivity(): DynamicActivityRelease;
  dispose(): void;
};

export function createDynamicSession(port: DynamicConnectPort): DynamicSession {
  const listeners = new Set<() => void>();
  const activities = new Set<symbol>();
  let state: DynamicSessionState = {
    status: 'idle',
    available: port.available,
    busy: false,
  };
  let active: AbortController | undefined;
  let autoConnectStarted = false;

  function setState(next: DynamicSessionState) {
    state = next;
    for (const listener of listeners) listener();
  }

  function finishAbort(controller: AbortController) {
    if (active === controller) active = undefined;
    activities.clear();
    const failure = classifyDynamicFailure(controller.signal.reason);
    setState({
      status: failure ? 'error' : 'idle',
      available: port.available,
      busy: false,
      error: failure ? dynamicErrorMessage(failure) : undefined,
    });
  }

  async function connect(granted = false) {
    const controller = new AbortController();
    const {signal} = controller;
    active = controller;
    activities.clear();
    setState({
      status: 'connecting',
      available: port.available,
      busy: false,
      signal,
    });
    signal.addEventListener('abort', () => finishAbort(controller), {
      once: true,
    });
    try {
      const driver = granted
        ? await port.connectGranted(controller)
        : await port.connect(controller);
      if (signal.aborted) return;
      if (driver) {
        setState({
          status: 'connected',
          available: port.available,
          busy: state.busy,
          signal,
          driver,
        });
      } else {
        controller.abort();
      }
    } catch (error) {
      controller.abort(error);
    }
  }

  function autoConnect() {
    if (!port.available || autoConnectStarted) return;
    autoConnectStarted = true;
    return connect(true);
  }

  function disconnect() {
    active?.abort(
      activities.size > 0 ? new DynamicFailure('transferStopped') : undefined,
    );
  }

  function beginActivity(): DynamicActivityRelease {
    if (state.status !== 'connected' || !active || active.signal.aborted) {
      return () => {};
    }
    const id = Symbol('activity');
    activities.add(id);
    if (!state.busy) setState({...state, busy: true});
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (!activities.delete(id)) return;
      if (activities.size === 0 && state.busy) {
        setState({...state, busy: false});
      }
    };
  }

  function dispose() {
    active?.abort();
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  return {
    getState: () => state,
    subscribe,
    connect,
    autoConnect,
    disconnect,
    beginActivity,
    dispose,
  };
}
