import {expect, test} from 'bun:test';
import {
  createWriteQueue,
  type WriteQueueOptions,
} from '../src/utils/write-queue';
import {deferred} from './deferred';

type Patch = {a?: number; b?: number; c?: number; layerId?: number};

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

test('keeps the confirmation of a flushed write while queueing another key', async () => {
  const first = deferred<Patch>();
  const second = deferred<Patch>();
  const sent: Patch[] = [];
  const successes: Patch[] = [];
  const queue = createWriteQueue<Patch, Patch>({
    send: (pending) => {
      sent.push(pending);
      return pending.layerId === 1 ? first.promise : second.promise;
    },
    merge: (pending, next) => ({...(pending ?? {}), ...next}),
    shouldFlushBefore: (pending, next) => pending.layerId !== next.layerId,
    onSuccess: (result) => successes.push(result),
    onError: () => {},
  });

  queue.queue({layerId: 1, a: 1});
  queue.queue({layerId: 2, b: 2}, true);
  expect(sent).toEqual([
    {layerId: 1, a: 1},
    {layerId: 2, b: 2},
  ]);

  first.resolve({layerId: 1, a: 10});
  await sleep(0);
  expect(successes).toEqual([{layerId: 1, a: 10}]);

  second.resolve({layerId: 2, b: 20});
  await sleep(0);
  expect(successes).toEqual([
    {layerId: 1, a: 10},
    {layerId: 2, b: 20},
  ]);
});

test('ignores the earlier response when a newer write for the same key is queued', async () => {
  const first = deferred<Patch>();
  const second = deferred<Patch>();
  const successes: Patch[] = [];
  let call = 0;
  const queue = createWriteQueue<Patch, Patch>({
    send: () => (call++ === 0 ? first.promise : second.promise),
    merge: (_pending, next) => next,
    key: (pending) => pending.layerId,
    onSuccess: (result) => successes.push(result),
    onError: () => {},
  });

  queue.queue({layerId: 1, a: 1}, true);
  queue.queue({layerId: 1, a: 2}, true);

  first.resolve({layerId: 1, a: 1});
  await sleep(0);
  expect(successes).toEqual([]);

  second.resolve({layerId: 1, a: 2});
  await sleep(0);
  expect(successes).toEqual([{layerId: 1, a: 2}]);
});

test('flushed writes stay confirmable across other keys but are superseded by their own key', async () => {
  const responses: Record<number, Array<ReturnType<typeof deferred<Patch>>>> = {
    1: [],
    2: [],
    3: [],
  };
  const sent: Patch[] = [];
  const successes: Patch[] = [];
  const queue = createWriteQueue<Patch, Patch>({
    send: (pending) => {
      sent.push(pending);
      const response = deferred<Patch>();
      responses[pending.layerId as number].push(response);
      return response.promise;
    },
    merge: (pending, next) => ({...(pending ?? {}), ...next}),
    shouldFlushBefore: (pending, next) => pending.layerId !== next.layerId,
    onSuccess: (result) => successes.push(result),
    onError: () => {},
  });

  queue.queue({layerId: 1, a: 1});
  queue.queue({layerId: 2, b: 2});
  queue.queue({layerId: 3, c: 3}, true);
  expect(sent).toEqual([
    {layerId: 1, a: 1},
    {layerId: 2, b: 2},
    {layerId: 3, c: 3},
  ]);

  responses[1][0].resolve({layerId: 1, a: 10});
  await sleep(0);
  expect(successes).toEqual([{layerId: 1, a: 10}]);

  queue.queue({layerId: 2, b: 20}, true);
  expect(sent).toHaveLength(4);

  responses[2][0].resolve({layerId: 2, b: 2});
  await sleep(0);
  expect(successes).toEqual([{layerId: 1, a: 10}]);

  responses[2][1].resolve({layerId: 2, b: 20});
  responses[3][0].resolve({layerId: 3, c: 3});
  await sleep(0);
  expect(successes).toEqual([
    {layerId: 1, a: 10},
    {layerId: 2, b: 20},
    {layerId: 3, c: 3},
  ]);
});

test('invalidate suppresses keyed in-flight confirmations', async () => {
  const request = deferred<Patch>();
  const successes: Patch[] = [];
  const errors: unknown[] = [];
  const queue = createWriteQueue<Patch, Patch>({
    send: () => request.promise,
    merge: (_pending, next) => next,
    key: (pending) => pending.layerId,
    onSuccess: (result) => successes.push(result),
    onError: (error) => errors.push(error),
  });

  queue.queue({layerId: 1, a: 1}, true);
  queue.invalidate();
  request.resolve({layerId: 1, a: 1});
  await sleep(0);
  expect(successes).toEqual([]);
  expect(errors).toEqual([]);
});

test('routes a synchronous send failure to onError without crashing queue callers', async () => {
  const errors: unknown[] = [];
  const queue = createWriteQueue<Patch, Patch>({
    send: () => {
      throw new Error('sync boom');
    },
    merge: (_pending, next) => next,
    onSuccess: () => {},
    onError: (error) => errors.push(error),
  });

  expect(() => queue.queue({a: 1}, true)).not.toThrow();
  await sleep(0);
  expect(errors).toHaveLength(1);
  expect((errors[0] as Error).message).toBe('sync boom');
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
  const successes: Patch[] = [];
  const queue = createWriteQueue<Patch, Patch>({
    send: async (pending) => {
      sent.push(pending);
      return pending;
    },
    merge: (pending, next) => ({...(pending ?? {}), ...next}),
    onSuccess: (result) => successes.push(result),
    onError: () => {},
    delayMs: 50,
  });

  queue.queue({a: 1});
  const result = await queue.runExclusive(async () => {
    expect(sent).toEqual([{a: 1}]);
    return {b: 2};
  });
  expect(result).toEqual({b: 2});
  expect(successes).toEqual([{a: 1}]);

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

test('reports busy from queued through in-flight until settled', async () => {
  const request = deferred<Patch>();
  const sent: Patch[] = [];
  const queue = createWriteQueue<Patch, Patch>({
    send: (pending) => {
      sent.push(pending);
      return request.promise;
    },
    merge: (pending, next) => ({...(pending ?? {}), ...next}),
    onSuccess: () => {},
    onError: () => {},
    delayMs: 5,
  });

  expect(queue.busy).toBe(false);
  queue.queue({a: 1});
  expect(queue.busy).toBe(true);

  await sleep(20);
  expect(sent).toEqual([{a: 1}]);
  expect(queue.busy).toBe(true);

  request.resolve({a: 1});
  await sleep(0);
  expect(queue.busy).toBe(false);
});

test('clears busy after a failed immediate write', async () => {
  const request = deferred<Patch>();
  const queue = createWriteQueue<Patch, Patch>({
    send: () => request.promise,
    merge: (_pending, next) => next,
    onSuccess: () => {},
    onError: () => {},
  });

  queue.queue({a: 1}, true);
  expect(queue.busy).toBe(true);

  request.reject(new Error('boom'));
  await sleep(0);
  expect(queue.busy).toBe(false);
});

test('invalidate clears busy for pending and in-flight writes', async () => {
  const request = deferred<Patch>();
  const queue = createWriteQueue<Patch, Patch>({
    send: () => request.promise,
    merge: (_pending, next) => next,
    onSuccess: () => {},
    onError: () => {},
    delayMs: 50,
  });

  queue.queue({a: 1});
  expect(queue.busy).toBe(true);
  queue.invalidate();
  expect(queue.busy).toBe(false);

  queue.queue({a: 2}, true);
  expect(queue.busy).toBe(true);
  queue.invalidate();
  expect(queue.busy).toBe(false);

  request.resolve({a: 2});
  await sleep(0);
  expect(queue.busy).toBe(false);
});

test('reports busy during exclusive runs and clears after settle or failure', async () => {
  const queue = createWriteQueue<Patch, Patch>({
    send: async (pending) => pending,
    merge: (_pending, next) => next,
    onSuccess: () => {},
    onError: () => {},
  });

  const request = deferred<Patch>();
  const running = queue.runExclusive(() => request.promise);
  expect(queue.busy).toBe(true);
  request.resolve({a: 1});
  expect(await running).toEqual({a: 1});
  expect(queue.busy).toBe(false);

  const failure = deferred<Patch>();
  const failing = queue.runExclusive(() => failure.promise);
  expect(queue.busy).toBe(true);
  failure.reject(new Error('boom'));
  await expect(failing).rejects.toThrow('boom');
  expect(queue.busy).toBe(false);
});
