import {expect, test} from 'bun:test';
import {
  DYNAMIC_FAILURE_MESSAGES,
  DynamicFailure,
} from '../src/utils/dynamic-failure';
import {
  classifyDynamicFailure,
  createDynamicSession,
  createWebHidPort,
  DYNAMIC_ERROR_MESSAGES,
  dynamicErrorMessage,
  dynamicTabs,
  resolveDynamicTab,
  type DynamicConnectPort,
  type DynamicErrorCode,
} from '../src/utils/dynamic-session';
import type {DynamicDriver, DynamicFeature} from '../src/utils/zmkx';
import {deferred} from './deferred';

function driverWith(...supported: DynamicFeature[]) {
  return {
    supports: (feature: DynamicFeature) => supported.includes(feature),
  } as unknown as DynamicDriver;
}

function fakePort({
  available = true,
  connect = async () => driverWith(),
  connectGranted = async () => undefined,
}: {
  available?: boolean;
  connect?: (session: AbortController) => Promise<DynamicDriver>;
  connectGranted?: (
    session: AbortController,
  ) => Promise<DynamicDriver | undefined>;
} = {}) {
  const calls = {
    connect: [] as AbortController[],
    connectGranted: [] as AbortController[],
  };
  const port: DynamicConnectPort = {
    available,
    connect: (session) => {
      calls.connect.push(session);
      return connect(session);
    },
    connectGranted: (session) => {
      calls.connectGranted.push(session);
      return connectGranted(session);
    },
  };
  return {port, calls};
}

test('classifies typed failures by code without matching messages', () => {
  expect(
    classifyDynamicFailure(new DOMException('cancelled', 'AbortError')),
  ).toBeUndefined();
  expect(
    classifyDynamicFailure(new DOMException('missing', 'NotFoundError')),
  ).toEqual({code: 'noDeviceSelected'});
  expect(dynamicErrorMessage({code: 'noDeviceSelected'})).toBe(
    'No device selected.',
  );
  expect(classifyDynamicFailure(new DynamicFailure('disconnected'))).toEqual({
    code: 'disconnected',
  });
  expect(
    classifyDynamicFailure(new Error('HW-75 Dynamic disconnected.')),
  ).toEqual({message: 'HW-75 Dynamic disconnected.'});
  expect(classifyDynamicFailure(new Error('custom failure'))).toEqual({
    message: 'custom failure',
  });
  expect(
    classifyDynamicFailure(new DOMException('denied', 'NotAllowedError')),
  ).toEqual({code: 'webHidFailed'});
  expect(
    classifyDynamicFailure(
      new DynamicFailure(
        'unsupportedFeature',
        'HW-75 Dynamic does not support Knob.',
      ),
    ),
  ).toEqual({message: 'HW-75 Dynamic does not support Knob.'});

  for (const [code, message] of Object.entries(DYNAMIC_ERROR_MESSAGES)) {
    const failure = new DynamicFailure(code as DynamicErrorCode);
    expect(classifyDynamicFailure(failure)).toEqual({
      code: code as DynamicErrorCode,
    });
    expect(dynamicErrorMessage({code: code as DynamicErrorCode})).toBe(message);
    expect(failure.message).toBe(message);
  }
});

test('session error messages match every session failure code', () => {
  const sessionCodes = Object.keys(DYNAMIC_FAILURE_MESSAGES)
    .filter((code) => code !== 'unsupportedFeature')
    .sort();
  expect(Object.keys(DYNAMIC_ERROR_MESSAGES).sort()).toEqual(sessionCodes);
  for (const code of sessionCodes) {
    const key = code as keyof typeof DYNAMIC_FAILURE_MESSAGES;
    expect(DYNAMIC_ERROR_MESSAGES[key as DynamicErrorCode]).toBe(
      DYNAMIC_FAILURE_MESSAGES[key],
    );
  }
});

test('auto-connect probes granted devices only once', async () => {
  const fake = fakePort({
    connectGranted: async () => driverWith('eink'),
  });
  const session = createDynamicSession(fake.port);

  const first = session.autoConnect();
  expect(session.autoConnect()).toBeUndefined();
  await first;

  expect(fake.calls.connectGranted).toHaveLength(1);
  expect(fake.calls.connect).toHaveLength(0);
  expect(session.getState().status).toBe('connected');
  expect(fake.calls.connectGranted[0].signal.aborted).toBe(false);

  expect(session.autoConnect()).toBeUndefined();
  expect(fake.calls.connectGranted).toHaveLength(1);
});

test('auto-connect skips when the transport is unavailable', () => {
  const fake = fakePort({available: false});
  const session = createDynamicSession(fake.port);

  expect(session.autoConnect()).toBeUndefined();
  expect(fake.calls.connectGranted).toHaveLength(0);
  expect(session.getState()).toMatchObject({status: 'idle', available: false});
});

test('connect transitions through connecting to connected and notifies subscribers', async () => {
  const pending = deferred<DynamicDriver>();
  const driver = driverWith('eink');
  const fake = fakePort({connect: () => pending.promise});
  const session = createDynamicSession(fake.port);
  const states: string[] = [];
  const unsubscribe = session.subscribe(() =>
    states.push(session.getState().status),
  );

  const attempt = session.connect();
  expect(session.getState()).toMatchObject({
    status: 'connecting',
    available: true,
    busy: false,
  });
  const controller = fake.calls.connect[0];
  expect(session.getState().signal).toBe(controller.signal);
  expect(controller.signal.aborted).toBe(false);

  pending.resolve(driver);
  await attempt;

  expect(session.getState()).toMatchObject({status: 'connected', driver});
  expect(session.getState().signal).toBe(controller.signal);
  expect(states).toEqual(['connecting', 'connected']);

  unsubscribe();
  session.disconnect();
  expect(states).toEqual(['connecting', 'connected']);
  expect(session.getState()).toMatchObject({status: 'idle', busy: false});
  expect(session.getState().driver).toBeUndefined();
});

test('granted and user-initiated connects use separate port operations', async () => {
  const fake = fakePort({
    connectGranted: async () => driverWith('rgb'),
  });
  const session = createDynamicSession(fake.port);

  await session.autoConnect();
  expect(fake.calls.connectGranted).toHaveLength(1);
  expect(fake.calls.connect).toHaveLength(0);

  session.disconnect();
  await session.connect();
  expect(fake.calls.connect).toHaveLength(1);
});

test('connect failures abort the session and map errors', async () => {
  const cases: Array<[unknown, string]> = [
    [
      new DOMException('The user cancelled', 'NotFoundError'),
      'No device selected.',
    ],
    [
      new DynamicFailure('selectDevice'),
      'Select one available HW-75 Dynamic in normal mode.',
    ],
    [new Error('unexpected transport error'), 'unexpected transport error'],
    [
      new DOMException('Permission denied', 'NotAllowedError'),
      'WebHID failed. Check permission and reconnect the module.',
    ],
  ];

  for (const [reason, message] of cases) {
    const fake = fakePort({
      connect: async () => {
        throw reason;
      },
    });
    const session = createDynamicSession(fake.port);
    await session.connect();

    expect(session.getState()).toMatchObject({
      status: 'error',
      error: message,
      busy: false,
    });
    expect(session.getState().signal).toBeUndefined();
    expect(session.getState().driver).toBeUndefined();
    expect(fake.calls.connect[0].signal.aborted).toBe(true);
  }
});

test('typed connect failures map by code across the port seam', async () => {
  const codes: DynamicErrorCode[] = [
    'noDeviceSelected',
    'selectDevice',
    'disconnected',
    'timedOut',
    'invalidInterface',
    'invalidReply',
    'webHidFailed',
  ];
  for (const code of codes) {
    const fake = fakePort({
      connect: async () => {
        throw new DynamicFailure(code);
      },
    });
    const session = createDynamicSession(fake.port);
    await session.connect();

    expect(session.getState()).toMatchObject({
      status: 'error',
      error: DYNAMIC_ERROR_MESSAGES[code],
      busy: false,
    });
  }
});

test('AbortError rejection cancels without surfacing a failure', async () => {
  const fake = fakePort({
    connect: async () => {
      throw new DOMException('cancelled', 'AbortError');
    },
  });
  const session = createDynamicSession(fake.port);
  await session.connect();

  expect(session.getState()).toMatchObject({status: 'idle', busy: false});
  expect(session.getState().error).toBeUndefined();
  expect(fake.calls.connect[0].signal.aborted).toBe(true);
});

test('reconnecting after an error clears the error state', async () => {
  let fail = true;
  const fake = fakePort({
    connect: async () => {
      if (fail) throw new Error('HW-75 Dynamic disconnected.');
      return driverWith('eink');
    },
  });
  const session = createDynamicSession(fake.port);
  await session.connect();
  expect(session.getState().status).toBe('error');

  fail = false;
  const attempt = session.connect();
  expect(session.getState()).toMatchObject({status: 'connecting'});
  expect(session.getState().error).toBeUndefined();
  await attempt;
  expect(session.getState().status).toBe('connected');
});

test('a missing granted device cancels silently', async () => {
  const fake = fakePort({connectGranted: async () => undefined});
  const session = createDynamicSession(fake.port);

  await session.connect(true);

  expect(session.getState()).toMatchObject({status: 'idle', busy: false});
  expect(session.getState().error).toBeUndefined();
  expect(fake.calls.connectGranted[0].signal.aborted).toBe(true);
});

test('disconnect during connection aborts the controller and ignores late results', async () => {
  const pending = deferred<DynamicDriver>();
  const fake = fakePort({connect: () => pending.promise});
  const session = createDynamicSession(fake.port);

  const attempt = session.connect();
  const controller = fake.calls.connect[0];
  session.disconnect();

  expect(controller.signal.aborted).toBe(true);
  expect(session.getState()).toMatchObject({status: 'idle', busy: false});
  expect(session.getState().error).toBeUndefined();

  pending.resolve(driverWith('eink'));
  await attempt;

  expect(session.getState()).toMatchObject({status: 'idle', busy: false});
  expect(session.getState().driver).toBeUndefined();
});

test('late rejection after cancel does not surface an error', async () => {
  const pending = deferred<DynamicDriver>();
  const fake = fakePort({connect: () => pending.promise});
  const session = createDynamicSession(fake.port);

  const attempt = session.connect();
  session.disconnect();
  pending.reject(new Error('late failure'));
  await attempt;

  expect(session.getState()).toMatchObject({status: 'idle', busy: false});
  expect(session.getState().error).toBeUndefined();
});

test('session abort reason maps to an error state and releases the driver', async () => {
  const fake = fakePort({connect: async () => driverWith('eink')});
  const session = createDynamicSession(fake.port);
  await session.connect();
  session.beginActivity();

  const reason = new DynamicFailure('timedOut');
  fake.calls.connect[0].abort(reason);

  expect(session.getState()).toMatchObject({
    status: 'error',
    error: 'HW-75 Dynamic timed out.',
    busy: false,
  });
  expect(session.getState().driver).toBeUndefined();
  expect(session.getState().signal).toBeUndefined();
  expect(fake.calls.connect[0].signal.reason).toBe(reason);
});

test('activity scopes mark the session busy until released', async () => {
  const fake = fakePort({connect: async () => driverWith('eink')});
  const session = createDynamicSession(fake.port);
  await session.connect();
  const busyStates: boolean[] = [];
  session.subscribe(() => busyStates.push(session.getState().busy));

  expect(session.getState().busy).toBe(false);
  const release = session.beginActivity();
  expect(session.getState().busy).toBe(true);
  release();
  expect(session.getState().busy).toBe(false);
  expect(busyStates).toEqual([true, false]);
});

test('overlapping activity scopes keep the session busy until all release', async () => {
  const fake = fakePort({connect: async () => driverWith('eink')});
  const session = createDynamicSession(fake.port);
  await session.connect();

  const first = session.beginActivity();
  const second = session.beginActivity();
  expect(session.getState().busy).toBe(true);

  first();
  expect(session.getState().busy).toBe(true);

  second();
  expect(session.getState().busy).toBe(false);
});

test('releasing an activity scope more than once is safe', async () => {
  const fake = fakePort({connect: async () => driverWith('eink')});
  const session = createDynamicSession(fake.port);
  await session.connect();
  const busyStates: boolean[] = [];
  session.subscribe(() => busyStates.push(session.getState().busy));

  const release = session.beginActivity();
  release();
  release();
  expect(session.getState().busy).toBe(false);
  expect(busyStates).toEqual([true, false]);
});

test('activity scopes are ignored unless connected', async () => {
  const fake = fakePort({connect: async () => driverWith('eink')});
  const session = createDynamicSession(fake.port);

  const idleRelease = session.beginActivity();
  expect(session.getState().busy).toBe(false);
  idleRelease();

  await session.connect();
  const release = session.beginActivity();
  expect(session.getState().busy).toBe(true);
  session.disconnect();
  expect(session.getState().busy).toBe(false);

  const staleRelease = session.beginActivity();
  expect(session.getState().busy).toBe(false);
  staleRelease();
  release();
  expect(session.getState().busy).toBe(false);
});

test('activity scopes from a previous connection cannot unlock new activity', async () => {
  const fake = fakePort({connect: async () => driverWith('eink')});
  const session = createDynamicSession(fake.port);
  await session.connect();
  const stale = session.beginActivity();
  session.disconnect();
  expect(session.getState().busy).toBe(false);

  await session.connect();
  const fresh = session.beginActivity();
  stale();
  expect(session.getState().busy).toBe(true);

  fresh();
  expect(session.getState().busy).toBe(false);
});

test('disconnect without activity clears a connected session without an error', async () => {
  const fake = fakePort({connect: async () => driverWith('eink')});
  const session = createDynamicSession(fake.port);
  await session.connect();

  session.disconnect();

  expect(session.getState()).toMatchObject({status: 'idle', busy: false});
  expect(session.getState().error).toBeUndefined();
  expect(session.getState().driver).toBeUndefined();
});

test('disconnect during activity reports the transfer stopped error', async () => {
  const fake = fakePort({connect: async () => driverWith('eink')});
  const session = createDynamicSession(fake.port);
  await session.connect();

  const release = session.beginActivity();
  expect(session.getState().busy).toBe(true);
  session.disconnect();

  expect(session.getState()).toMatchObject({
    status: 'error',
    busy: false,
    error: 'Transfer stopped. Unplug and reconnect the module before retrying.',
  });
  expect(session.getState().driver).toBeUndefined();
  const reason = fake.calls.connect[0].signal.reason;
  expect(reason).toBeInstanceOf(DynamicFailure);
  expect((reason as DynamicFailure).code).toBe('transferStopped');

  release();
  expect(session.getState()).toMatchObject({status: 'error', busy: false});
});

test('dispose aborts the active session and clears activity quietly', async () => {
  const fake = fakePort({connect: async () => driverWith('eink')});
  const session = createDynamicSession(fake.port);
  await session.connect();
  const controller = fake.calls.connect[0];
  const release = session.beginActivity();

  session.dispose();

  expect(controller.signal.aborted).toBe(true);
  expect(session.getState()).toMatchObject({status: 'idle', busy: false});
  expect(session.getState().error).toBeUndefined();
  release();
  expect(session.getState()).toMatchObject({status: 'idle', busy: false});
});

test('projects driver capabilities to available tabs', () => {
  expect(dynamicTabs(driverWith('eink', 'rgb', 'knob', 'screen'))).toEqual([
    'eink',
    'rgb',
    'knob',
    'demo',
    'screen',
    'settings',
    'device',
  ]);
  expect(dynamicTabs(driverWith('knob'))).toEqual(['knob', 'demo', 'device']);
  expect(dynamicTabs(driverWith('screen'))).toEqual([
    'screen',
    'settings',
    'device',
  ]);
  expect(dynamicTabs(driverWith())).toEqual(['device']);
});

test('resolves the active tab against available capabilities', () => {
  const tabs = dynamicTabs(driverWith('rgb'));
  expect(resolveDynamicTab(tabs, 'rgb')).toBe('rgb');
  expect(resolveDynamicTab(tabs, 'eink')).toBe('rgb');
  expect(resolveDynamicTab(tabs, 'device')).toBe('device');
  expect(resolveDynamicTab([], 'eink')).toBe('device');
});

test('WebHID port reports availability and rejects with typed failures', async () => {
  const port = createWebHidPort(undefined);
  expect(port.available).toBe(false);
  await expect(port.connect(new AbortController())).rejects.toThrow(
    'WebHID failed. Check permission and reconnect the module.',
  );
  await expect(port.connectGranted(new AbortController())).rejects.toThrow(
    'WebHID failed. Check permission and reconnect the module.',
  );
  for (const failure of [
    await port.connect(new AbortController()).catch((error) => error),
    await port.connectGranted(new AbortController()).catch((error) => error),
  ]) {
    expect(failure).toBeInstanceOf(DynamicFailure);
    expect((failure as DynamicFailure).code).toBe('webHidFailed');
  }
});
