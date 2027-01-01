import type {DynamicDriver} from './zmkx-driver';
import {connectDynamic, connectGrantedDynamic} from './zmkx-webhid';
import {INVALID_REPLY} from './zmkx-wire';

export const DYNAMIC_ERROR_MESSAGES = {
  noDeviceSelected: 'No device selected.',
  selectDevice: 'Select one available HW-75 Dynamic in normal mode.',
  disconnected: 'HW-75 Dynamic disconnected.',
  timedOut: 'HW-75 Dynamic timed out.',
  invalidInterface: 'Invalid HW-75 Dynamic interface.',
  invalidReply: INVALID_REPLY,
  transferStopped:
    'Transfer stopped. Unplug and reconnect the module before retrying.',
  webHidFailed: 'WebHID failed. Check permission and reconnect the module.',
} as const;

export type DynamicErrorCode = keyof typeof DYNAMIC_ERROR_MESSAGES;

export type DynamicFailure =
  {readonly code: DynamicErrorCode} | {readonly message: string};

const CODES_BY_MESSAGE: ReadonlyMap<string, DynamicErrorCode> = new Map(
  Object.entries(DYNAMIC_ERROR_MESSAGES).map(([code, message]) => [
    message,
    code as DynamicErrorCode,
  ]),
);

export function classifyDynamicFailure(
  reason: unknown,
): DynamicFailure | undefined {
  const failure = reason as
    {name?: unknown; message?: unknown} | null | undefined;
  if (failure?.name === 'AbortError') return undefined;
  if (failure?.name === 'NotFoundError') return {code: 'noDeviceSelected'};
  if (failure?.name === 'Error' && typeof failure.message === 'string') {
    const code = CODES_BY_MESSAGE.get(failure.message);
    return code ? {code} : {message: failure.message};
  }
  return {code: 'webHidFailed'};
}

export function dynamicErrorMessage(failure: DynamicFailure): string {
  return 'code' in failure
    ? DYNAMIC_ERROR_MESSAGES[failure.code]
    : failure.message;
}

export type DynamicTab =
  'eink' | 'rgb' | 'knob' | 'demo' | 'screen' | 'settings' | 'device';

export function dynamicTabs(
  driver: Pick<DynamicDriver, 'supports'>,
): DynamicTab[] {
  const tabs: DynamicTab[] = [];
  if (driver.supports('eink')) tabs.push('eink');
  if (driver.supports('rgb')) tabs.push('rgb');
  if (driver.supports('knob')) tabs.push('knob', 'demo');
  if (driver.supports('screen')) tabs.push('screen', 'settings');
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
        : Promise.reject(new Error(DYNAMIC_ERROR_MESSAGES.webHidFailed)),
    connectGranted: (session) =>
      hid
        ? connectGrantedDynamic(hid, session)
        : Promise.reject(new Error(DYNAMIC_ERROR_MESSAGES.webHidFailed)),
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
      activities.size > 0
        ? new Error(DYNAMIC_ERROR_MESSAGES.transferStopped)
        : undefined,
    );
  }

  function beginActivity(): DynamicActivityRelease {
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
