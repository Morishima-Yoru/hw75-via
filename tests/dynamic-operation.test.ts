import {expect, test} from 'bun:test';
import {createDynamicResource} from '../src/utils/dynamic-resource';

type Patch = {a?: number; b?: number};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

test('operation owns busy transitions and returns applied success results', async () => {
  const resource = createDynamicResource<number>({initialLoading: false});
  resource.setValue(1);
  const operation = resource.operation({
    errorMessage: 'operation failed',
  });
  const states: Array<{busy: boolean; error: string}> = [];
  const unsubscribe = operation.subscribe(() => {
    states.push(operation.getSnapshot());
  });

  const pending = deferred<number>();
  const running = operation.run(() => pending.promise, {
    apply: (value, result) => (value ?? 0) + result,
  });
  expect(operation.busy).toBe(true);
  expect(operation.error).toBe('');
  expect(states).toEqual([{busy: true, error: ''}]);

  let blockedCalled = false;
  const blocked = await operation.run(async () => {
    blockedCalled = true;
    return 99;
  });
  expect(blocked).toBeUndefined();
  expect(blockedCalled).toBe(false);

  pending.resolve(4);
  expect(await running).toBe(4);
  expect(resource.value).toBe(5);
  expect(operation.busy).toBe(false);
  expect(operation.error).toBe('');
  expect(states).toEqual([
    {busy: true, error: ''},
    {busy: false, error: ''},
  ]);
  unsubscribe();
});

test('operation routes failures to the resource or a local operation error sink', async () => {
  const resource = createDynamicResource<number>({initialLoading: false});
  resource.setValue(1);
  resource.setError('stale');

  const resourceOperation = resource.operation({errorMessage: 'write failed'});
  expect(await resourceOperation.run(async () => 2)).toBe(2);
  expect(resource.value).toBe(2);
  expect(resource.error).toBe('');
  expect(resourceOperation.error).toBe('');

  expect(
    await resourceOperation.run(async () => {
      throw new Error('boom');
    }),
  ).toBeUndefined();
  expect(resource.value).toBe(2);
  expect(resource.error).toBe('boom');
  expect(resourceOperation.error).toBe('boom');
  expect(resourceOperation.busy).toBe(false);

  resource.setError('keep');
  const localOperation = resource.operation({
    errorMessage: 'local failed',
    errorSink: 'operation',
    clearError: true,
  });
  expect(
    await localOperation.run(async () => {
      throw new TypeError('typed');
    }),
  ).toBeUndefined();
  expect(resource.error).toBe('keep');
  expect(localOperation.error).toBe('local failed');
  expect(localOperation.busy).toBe(false);

  expect(await localOperation.run(async () => 3)).toBe(3);
  expect(resource.value).toBe(3);
  expect(resource.error).toBe('keep');
  expect(localOperation.error).toBe('');
});

test('operation routes errors to a custom onError sink without touching resource error', async () => {
  const resource = createDynamicResource<number>({initialLoading: false});
  resource.setValue(7);
  resource.setError('existing');
  const errors: string[] = [];
  const operation = resource.operation({
    errorMessage: 'fallback',
    onError: (message) => errors.push(message),
  });

  expect(
    await operation.run(async () => {
      throw new Error('specific');
    }),
  ).toBeUndefined();
  expect(errors).toEqual(['specific']);
  expect(operation.error).toBe('specific');
  expect(resource.error).toBe('existing');
  expect(resource.value).toBe(7);

  expect(
    await operation.run(async () => {
      throw new TypeError('typed');
    }),
  ).toBeUndefined();
  expect(errors).toEqual(['specific', 'fallback']);
  expect(operation.error).toBe('fallback');
  expect(resource.error).toBe('existing');
  expect(operation.busy).toBe(false);
});

test('operation does not start when the resource is inactive', async () => {
  const abort = new AbortController();
  const resource = createDynamicResource<number>({
    signal: abort.signal,
    initialLoading: false,
  });
  const operation = resource.operation({errorMessage: 'failed'});
  abort.abort();
  let called = 0;
  expect(
    await operation.run(async () => {
      called++;
      return 1;
    }),
  ).toBeUndefined();
  expect(called).toBe(0);
  expect(operation.busy).toBe(false);

  resource.stop();
  expect(
    await operation.run(async () => {
      called++;
      return 2;
    }),
  ).toBeUndefined();
  expect(called).toBe(0);
  expect(operation.busy).toBe(false);
});

test('operation only settles busy when the run is still active after abort', async () => {
  const abort = new AbortController();
  const resource = createDynamicResource<number>({
    signal: abort.signal,
    initialLoading: false,
  });
  resource.setValue(1);
  const operation = resource.operation({errorMessage: 'failed'});
  let notifications = 0;
  operation.subscribe(() => {
    notifications++;
  });

  const pending = deferred<number>();
  const running = operation.run(() => pending.promise);
  expect(operation.busy).toBe(true);
  expect(notifications).toBe(1);

  abort.abort();
  pending.reject(new Error('late failure'));
  expect(await running).toBeUndefined();

  expect(resource.value).toBe(1);
  expect(resource.error).toBe('');
  expect(operation.error).toBe('');
  expect(notifications).toBe(1);
  expect(operation.busy).toBe(true);
});

test('operation suppresses updates after stop and resets on the next begin', async () => {
  const resource = createDynamicResource<number>({initialLoading: false});
  resource.setValue(1);
  const operation = resource.operation({errorMessage: 'failed'});
  let notifications = 0;
  operation.subscribe(() => {
    notifications++;
  });

  const pending = deferred<number>();
  const running = operation.run(() => pending.promise);
  expect(operation.busy).toBe(true);
  expect(notifications).toBe(1);

  resource.stop();
  pending.resolve(5);
  expect(await running).toBeUndefined();

  expect(resource.value).toBe(1);
  expect(resource.error).toBe('');
  expect(operation.busy).toBe(true);
  expect(notifications).toBe(1);

  resource.begin();
  expect(operation.busy).toBe(false);
  expect(operation.error).toBe('');
  expect(notifications).toBe(2);

  expect(await operation.run(async () => 6)).toBe(6);
  expect(resource.value).toBe(6);
  expect(operation.busy).toBe(false);
});

test('operation ignores stale runs that settle after stop and begin', async () => {
  const resource = createDynamicResource<number>({initialLoading: false});
  resource.setValue(1);
  const operation = resource.operation({errorMessage: 'failed'});

  const oldTask = deferred<number>();
  const oldRun = operation.run(() => oldTask.promise);
  resource.stop();
  resource.begin();

  const freshTask = deferred<number>();
  const freshRun = operation.run(() => freshTask.promise);
  expect(operation.busy).toBe(true);

  oldTask.resolve(99);
  expect(await oldRun).toBeUndefined();
  expect(operation.busy).toBe(true);
  expect(resource.value).toBe(1);

  freshTask.resolve(3);
  expect(await freshRun).toBe(3);
  expect(resource.value).toBe(3);
  expect(operation.busy).toBe(false);
});

test('operation reset cancels an in-flight run without applying results or errors', async () => {
  const resource = createDynamicResource<number>({initialLoading: false});
  resource.setValue(1);
  const operation = resource.operation({errorMessage: 'failed'});

  const staleTask = deferred<number>();
  const staleRun = operation.run(() => staleTask.promise);
  operation.reset();
  expect(operation.busy).toBe(false);

  const freshTask = deferred<number>();
  const freshRun = operation.run(() => freshTask.promise);
  expect(operation.busy).toBe(true);

  staleTask.resolve(99);
  expect(await staleRun).toBeUndefined();
  expect(operation.busy).toBe(true);
  expect(resource.value).toBe(1);

  freshTask.resolve(4);
  expect(await freshRun).toBe(4);
  expect(resource.value).toBe(4);
  expect(operation.busy).toBe(false);

  const failing = deferred<number>();
  const failingRun = operation.run(() => failing.promise);
  operation.reset();
  failing.reject(new Error('late failure'));
  expect(await failingRun).toBeUndefined();
  expect(resource.error).toBe('');
  expect(operation.busy).toBe(false);

  await operation.run(async () => {
    throw new Error('boom');
  });
  expect(operation.error).toBe('boom');
  operation.reset();
  expect(operation.error).toBe('');
});

test('operation begin is idempotent while the resource is already alive', async () => {
  const resource = createDynamicResource<number>({initialLoading: false});
  const operation = resource.operation({errorMessage: 'failed'});
  const pending = deferred<number>();
  const running = operation.run(() => pending.promise);

  resource.begin();
  expect(operation.busy).toBe(true);

  pending.resolve(3);
  expect(await running).toBe(3);
  expect(resource.value).toBe(3);
  expect(operation.busy).toBe(false);
});

test('operation allows overlapping runs and lets the latest run win when singleFlight is off', async () => {
  const resource = createDynamicResource<number>({initialLoading: false});
  const operation = resource.operation({
    errorMessage: 'failed',
    singleFlight: false,
  });
  const first = deferred<number>();
  const second = deferred<number>();

  const firstRun = operation.run(() => first.promise);
  const secondRun = operation.run(() => second.promise);
  expect(operation.busy).toBe(true);

  first.resolve(1);
  expect(await firstRun).toBeUndefined();
  expect(resource.value).toBeUndefined();
  expect(operation.busy).toBe(true);

  second.resolve(2);
  expect(await secondRun).toBe(2);
  expect(resource.value).toBe(2);
  expect(operation.busy).toBe(false);
});

test('blocked operation runs leave an existing error untouched', async () => {
  const resource = createDynamicResource<number>({initialLoading: false});
  resource.setError('existing');
  const operation = resource.operation({errorMessage: 'failed'});
  const pending = deferred<number>();
  const running = operation.run(() => pending.promise);
  resource.setError('later');

  let blockedCalled = false;
  expect(
    await operation.run(async () => {
      blockedCalled = true;
      return 1;
    }),
  ).toBeUndefined();
  expect(blockedCalled).toBe(false);
  expect(resource.error).toBe('later');

  pending.resolve(5);
  expect(await running).toBe(5);
});

test('operation flushes queued writes before running and drops stale results', async () => {
  const sent: Patch[] = [];
  const events: string[] = [];
  const resource = createDynamicResource<Patch>({initialLoading: false});
  resource.setValue({a: 1});
  const queue = resource.write<Patch, Patch>({
    send: async (pending) => {
      events.push(`send:${pending.b ?? ''}`);
      sent.push(pending);
      return pending;
    },
    errorMessage: 'write failed',
  });
  const operation = resource.operation({
    queue,
    errorMessage: 'layout failed',
    clearError: true,
  });

  queue.queue({b: 2});
  resource.setError('old');
  const result = await operation.run(async () => {
    events.push('task');
    expect(sent).toEqual([{b: 2}]);
    return {a: 3};
  });
  expect(events).toEqual(['send:2', 'task']);
  expect(result).toEqual({a: 3});
  expect(resource.value).toEqual({a: 3});
  expect(resource.error).toBe('');

  const task = deferred<Patch>();
  const running = operation.run(() => task.promise);
  queue.queue({a: 4}, true);
  task.resolve({a: 99});
  expect(await running).toBeUndefined();
  expect(operation.busy).toBe(false);
});

test('operation clears errors set during a clearError success when configured', async () => {
  const resource = createDynamicResource<number>({initialLoading: false});
  const clearing = resource.operation({
    errorMessage: 'failed',
    clearError: true,
  });
  expect(
    await clearing.run(async () => {
      resource.setError('concurrent');
      return 8;
    }),
  ).toBe(8);
  expect(resource.error).toBe('');
  expect(clearing.error).toBe('');

  const preserving = resource.operation({errorMessage: 'failed'});
  expect(
    await preserving.run(async () => {
      resource.setError('keep');
      return 9;
    }),
  ).toBe(9);
  expect(resource.error).toBe('keep');
});

test('operation can preserve existing errors when clearErrorOnStart is disabled', async () => {
  const resource = createDynamicResource<number>({initialLoading: false});
  resource.setError('existing');
  const operation = resource.operation({
    errorMessage: 'failed',
    clearErrorOnStart: false,
  });

  expect(await operation.run(async () => 5)).toBe(5);
  expect(resource.error).toBe('existing');
  expect(operation.error).toBe('');
});
