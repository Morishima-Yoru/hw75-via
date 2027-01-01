import {expect, test} from 'bun:test';
import {
  createWriteQueue,
  type WriteQueueOptions,
} from '../src/utils/write-queue';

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

test('coalesces queued patches and sends them after the delay', async () => {
  const sent: Patch[] = [];
  const results: Patch[] = [];
  const queue = createWriteQueue<Patch, Patch>({
    send: async (pending) => {
      sent.push(pending);
      return {...pending, applied: 1} as Patch;
    },
    merge: (pending, next) => ({...(pending ?? {}), ...next}),
    onSuccess: (result) => results.push(result),
    onError: () => {
      throw new Error('unexpected write error');
    },
    delayMs: 5,
  });

  queue.queue({a: 1});
  queue.queue({b: 2});
  expect(sent).toEqual([]);

  await sleep(20);
  expect(sent).toEqual([{a: 1, b: 2}]);
  expect(results).toEqual([{a: 1, b: 2, applied: 1}]);
});

test('flushes immediately and skips empty patches', () => {
  const sent: Patch[] = [];
  const queue = createWriteQueue<Patch, Patch>({
    send: async (pending) => {
      sent.push(pending);
      return pending;
    },
    merge: (pending, next) => ({...(pending ?? {}), ...next}),
    isEmpty: (pending) => Object.keys(pending).length === 0,
    onSuccess: () => {},
    onError: () => {},
    delayMs: 50,
  });

  queue.queue({}, true);
  expect(sent).toEqual([]);

  queue.queue({a: 1}, true);
  queue.queue({b: 2}, true);
  expect(sent).toEqual([{a: 1}, {b: 2}]);
});

test('ignores a stale response after a newer write is queued', async () => {
  const first = deferred<Patch>();
  const second = deferred<Patch>();
  const successes: Patch[] = [];
  let call = 0;
  const queue = createWriteQueue<Patch, Patch>({
    send: () => (call++ === 0 ? first.promise : second.promise),
    merge: (_pending, next) => next,
    onSuccess: (result) => successes.push(result),
    onError: () => {},
  });

  queue.queue({a: 1}, true);
  queue.queue({a: 2}, true);

  first.resolve({a: 1});
  await sleep(0);
  expect(successes).toEqual([]);

  second.resolve({a: 2});
  await sleep(0);
  expect(successes).toEqual([{a: 2}]);
});

test('flushes the pending patch before switching knob layer', () => {
  const sent: Patch[] = [];
  const queue = createWriteQueue<Patch, Patch>({
    send: async (pending) => {
      sent.push(pending);
      return pending;
    },
    merge: (pending, next) => (pending ? {...pending, ...next} : next),
    shouldFlushBefore: (pending, next) => pending.layerId !== next.layerId,
    onSuccess: () => {},
    onError: () => {},
    delayMs: 50,
  });

  queue.queue({layerId: 1, a: 1});
  queue.queue({layerId: 2, b: 2}, true);

  expect(sent).toEqual([
    {layerId: 1, a: 1},
    {layerId: 2, b: 2},
  ]);
});

test('invalidate drops pending and in-flight writes', async () => {
  const request = deferred<Patch>();
  const sent: Patch[] = [];
  const successes: Patch[] = [];
  const queue = createWriteQueue<Patch, Patch>({
    send: (pending) => {
      sent.push(pending);
      return request.promise;
    },
    merge: (_pending, next) => next,
    onSuccess: (result) => successes.push(result),
    onError: () => {},
    delayMs: 5,
  });

  queue.queue({a: 1});
  queue.invalidate();
  await sleep(20);
  expect(sent).toEqual([]);

  queue.queue({a: 2}, true);
  queue.invalidate();

  request.resolve({a: 2});
  await sleep(0);
  expect(successes).toEqual([]);
});

test('aborted signal suppresses sends and callbacks', async () => {
  const controller = new AbortController();
  const sent: Patch[] = [];
  const successes: Patch[] = [];
  const errors: unknown[] = [];
  const request = deferred<Patch>();
  const queue = createWriteQueue<Patch, Patch>({
    send: (pending) => {
      sent.push(pending);
      return pending.a === 1
        ? request.promise
        : Promise.reject(new Error('unexpected write'));
    },
    merge: (_pending, next) => next,
    signal: controller.signal,
    onSuccess: (result) => successes.push(result),
    onError: (error) => errors.push(error),
  });

  queue.queue({a: 1}, true);
  controller.abort();
  request.resolve({a: 1});
  await sleep(0);
  queue.queue({a: 2}, true);
  await sleep(0);

  expect(sent).toEqual([{a: 1}]);
  expect(successes).toEqual([]);
  expect(errors).toEqual([]);
});

test('reads delayMs when scheduling each timer', async () => {
  const sent: Patch[] = [];
  const options: WriteQueueOptions<Patch, Patch> = {
    send: async (pending) => {
      sent.push(pending);
      return pending;
    },
    merge: (_pending, next) => next,
    onSuccess: () => {},
    onError: () => {},
    delayMs: 1000,
  };
  const queue = createWriteQueue(options);
  options.delayMs = 5;

  queue.queue({a: 1});
  await sleep(20);
  expect(sent).toEqual([{a: 1}]);
});

test('runExclusive flushes pending, returns current results, and drops stale or aborted ones', async () => {
  const sent: Patch[] = [];
  const queue = createWriteQueue<Patch, Patch>({
    send: async (pending) => {
      sent.push(pending);
      return pending;
    },
    merge: (pending, next) => ({...(pending ?? {}), ...next}),
    onSuccess: () => {},
    onError: () => {},
    delayMs: 50,
  });

  queue.queue({a: 1});
  const result = await queue.runExclusive(async () => {
    expect(sent).toEqual([{a: 1}]);
    return {b: 2};
  });
  expect(result).toEqual({b: 2});

  const pending = deferred<Patch>();
  const exclusive = queue.runExclusive(() => pending.promise);
  queue.queue({a: 3}, true);
  pending.resolve({a: 99});
  expect(await exclusive).toBeUndefined();
  expect(sent).toEqual([{a: 1}, {a: 3}]);

  await expect(
    queue.runExclusive(() => Promise.reject(new Error('boom'))),
  ).rejects.toThrow('boom');

  const controller = new AbortController();
  const aborted = createWriteQueue<Patch, Patch>({
    send: async (pending) => pending,
    merge: (_pending, next) => next,
    signal: controller.signal,
    onSuccess: () => {},
    onError: () => {},
  });
  const never = deferred<Patch>();
  const waiting = aborted.runExclusive(() => never.promise);
  controller.abort();
  never.reject(new Error('aborted'));
  expect(await waiting).toBeUndefined();
});
