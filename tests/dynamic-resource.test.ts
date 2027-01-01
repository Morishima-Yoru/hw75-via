import {expect, test} from 'bun:test';
import {DynamicFailure} from '../src/utils/dynamic-failure';
import {
  createDynamicResource,
  errorMessage,
  type ResourceWriteOptions,
} from '../src/utils/dynamic-resource';

type Patch = {a?: number; b?: number; layerId?: number};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('classifies plain Error and typed failure messages and falls back otherwise', () => {
  expect(errorMessage(new Error('plain'), 'fallback')).toBe('plain');
  expect(errorMessage(new DynamicFailure('disconnected'), 'fallback')).toBe(
    'HW-75 Dynamic disconnected.',
  );
  expect(errorMessage(new TypeError('typed'), 'fallback')).toBe('fallback');
  expect(
    errorMessage(new DOMException('aborted', 'AbortError'), 'fallback'),
  ).toBe('fallback');
  expect(errorMessage({name: 'Error', message: 'fake'}, 'fallback')).toBe(
    'fallback',
  );
  expect(errorMessage('boom', 'fallback')).toBe('fallback');
  expect(errorMessage(undefined, 'fallback')).toBe('fallback');
});

test('loads a value and clears a previous error', async () => {
  const resource = createDynamicResource<string>();
  resource.setError('old');

  await resource.load(async () => 'ready', 'load failed');

  expect(resource.value).toBe('ready');
  expect(resource.loading).toBe(false);
  expect(resource.error).toBe('');
});

test('load without a loader resets the resource without loading', async () => {
  const resource = createDynamicResource<string>();
  resource.setValue('previous');

  await resource.load(undefined, 'load failed');

  expect(resource.value).toBeUndefined();
  expect(resource.loading).toBe(false);
  expect(resource.error).toBe('');
});

test('drops stale load results and partial updates when a newer load starts', async () => {
  const first = deferred<string>();
  const second = deferred<string>();
  const resource = createDynamicResource<{a?: number; b?: number}>();
  const firstLoad = resource.load(async (context) => {
    const value = await first.promise;
    context.setValue({a: value.length});
    return {a: value.length};
  }, 'load failed');
  const secondLoad = resource.load(async (context) => {
    const value = await second.promise;
    context.setValue({b: value.length});
    return {b: value.length};
  }, 'load failed');

  expect(resource.loading).toBe(true);
  second.resolve('new');
  await secondLoad;
  expect(resource.value).toEqual({b: 3});
  expect(resource.loading).toBe(false);

  first.resolve('old');
  await firstLoad;
  expect(resource.value).toEqual({b: 3});
});

test('keeps partial load updates when a later load step fails', async () => {
  const resource = createDynamicResource<{
    state?: string;
    indicator?: string;
  }>();
  await resource.load(async (context) => {
    context.setValue({state: 'on'});
  }, 'load failed');
  expect(resource.value).toEqual({state: 'on'});
  expect(resource.loading).toBe(false);
  expect(resource.error).toBe('');

  const failing = createDynamicResource<{state?: string; indicator?: string}>();
  await failing.load(async (context) => {
    context.setValue({state: 'on'});
    throw new Error('indicator failed');
  }, 'load failed');
  expect(failing.value).toEqual({state: 'on'});
  expect(failing.loading).toBe(false);
  expect(failing.error).toBe('indicator failed');
});

test('ignores load errors after abort and drops load results after stop', async () => {
  const abort = new AbortController();
  const resource = createDynamicResource<string>({
    signal: abort.signal,
  });
  const failed = deferred<string>();
  const failing = resource.load(() => failed.promise, 'cannot load');
  abort.abort();
  failed.reject(new Error('network'));
  await failing;
  expect(resource.error).toBe('');
  expect(resource.loading).toBe(false);

  const pending = deferred<string>();
  const loading = resource.load(() => pending.promise, 'cannot load');
  resource.stop();
  pending.resolve('late');
  await loading;
  expect(resource.value).toBeUndefined();
});

test('stale load errors are dropped after a newer load starts', async () => {
  const first = deferred<string>();
  const resource = createDynamicResource<string>();
  const firstLoad = resource.load(() => first.promise, 'load failed');
  const secondLoad = resource.load(async () => 'fresh', 'load failed');
  await secondLoad;

  first.reject(new Error('stale failure'));
  await firstLoad;

  expect(resource.value).toBe('fresh');
  expect(resource.error).toBe('');
});

test('optimistic default keeps an unloaded value undefined', () => {
  const resource = createDynamicResource<Patch>();
  const queue = resource.write<Patch, Patch>({
    send: async (pending) => pending,
    errorMessage: 'save failed',
  });

  queue.queue({a: 1});

  expect(resource.value).toBeUndefined();
  queue.invalidate();
});

test('applies optimistic merge, confirmed replace and clears errors when configured', async () => {
  const sent: Patch[] = [];
  const response = deferred<Patch>();
  const resource = createDynamicResource<Patch>({initialLoading: false});
  resource.setValue({a: 1});
  resource.setError('previous');
  const queue = resource.write<Patch, Patch>({
    send: (pending) => {
      sent.push(pending);
      return response.promise;
    },
    clearError: true,
    errorMessage: 'save failed',
  });

  queue.queue({b: 2});
  expect(resource.value).toEqual({a: 1, b: 2});
  expect(resource.error).toBe('');
  expect(sent).toEqual([]);

  resource.setError('again');
  queue.flush();
  expect(sent).toEqual([{b: 2}]);
  response.resolve({a: 9, b: 8});
  await sleep(0);

  expect(resource.value).toEqual({a: 9, b: 8});
  expect(resource.error).toBe('');
});

test('wires merge, empty skip, flush policy and custom transforms through the queue', () => {
  const sent: Patch[] = [];
  const resource = createDynamicResource<Patch>({initialLoading: false});
  resource.setValue({a: 1});
  const options: ResourceWriteOptions<Patch, Patch, Patch> = {
    send: async (pending) => {
      sent.push(pending);
      return pending;
    },
    optimistic: (value, next) => (value ? {...value, ...next} : value),
    confirmed: (value, result) => ({
      ...value,
      a: result.a,
    }),
    shouldFlushBefore: (pending, next) => pending.layerId !== next.layerId,
    errorMessage: 'save failed',
  };
  const queue = resource.write(options);

  queue.queue({layerId: 1, a: 2});
  queue.queue({layerId: 2, b: 3}, true);
  expect(sent).toEqual([
    {layerId: 1, a: 2},
    {layerId: 2, b: 3},
  ]);
  expect(resource.value).toEqual({a: 2, b: 3, layerId: 2});

  queue.queue({}, true);
  expect(sent).toHaveLength(2);
});

test('sets fallback error from failed send and only accepts plain Error messages', async () => {
  const resource = createDynamicResource<Patch>({initialLoading: false});
  resource.setValue({a: 1});
  const typed = resource.write<Patch, Patch>({
    send: async () => {
      throw new TypeError('typed');
    },
    errorMessage: 'save failed',
  });
  typed.queue({b: 2}, true);
  await sleep(0);

  expect(resource.error).toBe('save failed');
  expect(resource.value).toEqual({a: 1, b: 2});

  const plainResource = createDynamicResource<Patch>({initialLoading: false});
  plainResource.setValue({a: 1});
  const plain = plainResource.write<Patch, Patch>({
    send: async () => {
      throw new Error('specific failure');
    },
    errorMessage: 'save failed',
  });
  plain.queue({b: 2}, true);
  await sleep(0);

  expect(plainResource.error).toBe('specific failure');
});

test('abort suppresses queued sends and send errors', async () => {
  const abort = new AbortController();
  const sent: Patch[] = [];
  const resource = createDynamicResource<Patch>({
    signal: abort.signal,
    initialLoading: false,
  });
  resource.setValue({a: 1});
  const queue = resource.write<Patch, Patch>({
    send: async (pending) => {
      sent.push(pending);
      return pending;
    },
    errorMessage: 'save failed',
  });
  abort.abort();
  queue.queue({a: 2}, true);
  await sleep(0);

  expect(sent).toEqual([]);
  expect(resource.error).toBe('');

  const abortError = new AbortController();
  const failing = deferred<Patch>();
  const errorResource = createDynamicResource<Patch>({
    signal: abortError.signal,
    initialLoading: false,
  });
  errorResource.setValue({a: 1});
  const failingQueue = errorResource.write<Patch, Patch>({
    send: () => failing.promise,
    errorMessage: 'save failed',
  });
  failingQueue.queue({b: 2}, true);
  abortError.abort();
  failing.reject(new TypeError('ignored'));
  await sleep(0);

  expect(errorResource.error).toBe('');
});

test('stop invalidates pending and in-flight writes', async () => {
  const sent: Patch[] = [];
  const pending = deferred<Patch>();
  const resource = createDynamicResource<Patch>({initialLoading: false});
  resource.setValue({a: 1});
  const queue = resource.write<Patch, Patch>({
    send: (pendingWrite) => {
      sent.push(pendingWrite);
      return pending.promise;
    },
    errorMessage: 'save failed',
  });

  queue.queue({b: 2}, true);
  resource.stop();
  pending.resolve({a: 9, b: 9});
  await sleep(0);
  expect(sent).toEqual([{b: 2}]);
  expect(resource.value).toEqual({a: 1, b: 2});

  const rejected = deferred<Patch>();
  const errorResource = createDynamicResource<Patch>({initialLoading: false});
  errorResource.setValue({a: 1});
  const errorQueue = errorResource.write<Patch, Patch>({
    send: () => rejected.promise,
    errorMessage: 'save failed',
  });
  errorQueue.queue({b: 2}, true);
  errorResource.stop();
  rejected.reject(new Error('late failure'));
  await sleep(0);
  expect(errorResource.error).toBe('');

  const voided: Patch[] = [];
  const pendingTimer = createDynamicResource<Patch>({initialLoading: false});
  const timerQueue = pendingTimer.write<Patch, Patch>({
    send: async (pendingWrite) => {
      voided.push(pendingWrite);
      return pendingWrite;
    },
    errorMessage: 'save failed',
  });
  timerQueue.queue({a: 2});
  pendingTimer.stop();
  await sleep(150);
  expect(voided).toEqual([]);
});

test('queue.runExclusive flushes pending writes and drops stale, stopped or aborted results', async () => {
  const sent: Patch[] = [];
  const resource = createDynamicResource<Patch>({initialLoading: false});
  resource.setValue({a: 1});
  const queue = resource.write<Patch, Patch>({
    send: async (pending) => {
      sent.push(pending);
      return pending;
    },
    errorMessage: 'save failed',
  });

  queue.queue({b: 2});
  const result = await queue.runExclusive(async () => {
    expect(sent).toEqual([{b: 2}]);
    return {a: 3};
  });
  expect(result).toEqual({a: 3});

  const pending = deferred<Patch>();
  const stale = queue.runExclusive(() => pending.promise);
  queue.queue({a: 4}, true);
  pending.resolve({a: 99});
  expect(await stale).toBeUndefined();

  const stoppedRequest = deferred<Patch>();
  const stopped = queue.runExclusive(() => stoppedRequest.promise);
  resource.stop();
  stoppedRequest.resolve({a: 5});
  expect(await stopped).toBeUndefined();

  const abort = new AbortController();
  const abortResource = createDynamicResource<Patch>({
    signal: abort.signal,
    initialLoading: false,
  });
  const abortQueue = abortResource.write<Patch, Patch>({
    send: async (pending) => pending,
    errorMessage: 'save failed',
  });
  const never = deferred<Patch>();
  const aborted = abortQueue.runExclusive(() => never.promise);
  abort.abort();
  never.resolve({a: 6});
  expect(await aborted).toBeUndefined();
});

test('run applies confirmed results, clears errors and ignores results after abort or stop', async () => {
  const sent: Patch[] = [];
  const resource = createDynamicResource<Patch>({initialLoading: false});
  resource.setValue({a: 1});
  const queue = resource.write<Patch, Patch>({
    send: async (pending) => {
      sent.push(pending);
      return pending;
    },
    errorMessage: 'save failed',
  });

  resource.setError('old');
  const result = await resource.run(async () => ({a: 7}), {
    queue,
    errorMessage: 'layout failed',
    clearError: true,
  });
  expect(sent).toEqual([]);
  expect(result).toEqual({a: 7});
  expect(resource.value).toEqual({a: 7});
  expect(resource.error).toBe('');

  resource.setError('old');
  const failed = await resource.run(
    async () => {
      throw new Error('layout broke');
    },
    {queue, errorMessage: 'layout failed', clearError: true},
  );
  expect(failed).toBeUndefined();
  expect(resource.error).toBe('layout broke');

  const abort = new AbortController();
  const abortResource = createDynamicResource<Patch>({
    signal: abort.signal,
    initialLoading: false,
  });
  abortResource.setValue({a: 1});
  const call = deferred<Patch>();
  const running = abortResource.run(() => call.promise, {
    errorMessage: 'failed',
  });
  abort.abort();
  call.resolve({a: 2});
  expect(await running).toBeUndefined();
  expect(abortResource.value).toEqual({a: 1});

  const call2 = deferred<Patch>();
  const stopping = abortResource.run(() => call2.promise, {
    errorMessage: 'failed',
  });
  abortResource.stop();
  call2.reject(new Error('late'));
  expect(await stopping).toBeUndefined();
  expect(abortResource.error).toBe('');
});

test('run supports custom apply and error sinks', async () => {
  const resource = createDynamicResource<Patch>({initialLoading: false});
  resource.setValue({a: 1});
  resource.setError('stale');
  const errors: string[] = [];

  await resource.run(async () => 5, {
    errorMessage: 'apply failed',
    apply: (value, result) => ({...value, a: (value?.a ?? 0) + result}),
    clearError: true,
  });
  expect(resource.value).toEqual({a: 6});
  expect(resource.error).toBe('');

  await resource.run(
    async () => {
      throw new TypeError('typed');
    },
    {
      errorMessage: 'apply failed',
      onError: (message) => errors.push(message),
    },
  );
  expect(errors).toEqual(['apply failed']);
  expect(resource.error).toBe('');
});

test('notifies subscribers only when snapshot content changes', () => {
  const resource = createDynamicResource<string>();
  let calls = 0;
  const unsubscribe = resource.subscribe(() => {
    calls++;
  });

  resource.setValue('a');
  resource.setError('bad');
  resource.clearError();
  expect(calls).toBe(3);

  resource.setError('');
  expect(calls).toBe(3);

  unsubscribe();
  resource.setValue('b');
  expect(calls).toBe(3);
});
