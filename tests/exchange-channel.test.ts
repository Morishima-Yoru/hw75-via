import {expect, test} from 'bun:test';
import {
  DYNAMIC_FAILURE_MESSAGES,
  DynamicFailure,
} from '../src/utils/dynamic-failure';
import {
  createExchangeChannel,
  type ExchangePort,
} from '../src/utils/zmkx-channel';
import {REPORT_BYTES} from '../src/utils/zmkx-wire';

const INVALID_REPLY = DYNAMIC_FAILURE_MESSAGES.invalidReply;

type WriteHandler = (
  fragment: Uint8Array,
  index: number,
) => Promise<void> | void;

function memoryPort(options: {check?: () => void; write?: WriteHandler} = {}) {
  const writes: Uint8Array[] = [];
  const listeners = new Set<(report: DataView | null) => void>();
  let checks = 0;
  let teardowns = 0;
  const port: ExchangePort = {
    check() {
      checks++;
      options.check?.();
    },
    async write(fragment) {
      const index = writes.length;
      writes.push(fragment);
      await options.write?.(fragment, index);
    },
    subscribe(onReport) {
      listeners.add(onReport);
      return () => {
        teardowns++;
        listeners.delete(onReport);
      };
    },
  };
  return {
    port,
    writes,
    checks: () => checks,
    teardowns: () => teardowns,
    listeners: () => listeners.size,
    emit(report: DataView | null) {
      for (const listener of [...listeners]) listener(report);
    },
  };
}

function packet(payload: Uint8Array) {
  const bytes = new Uint8Array(REPORT_BYTES + 1);
  bytes[1] = payload.length;
  bytes.set(payload, 2);
  return new DataView(bytes.buffer, 1, REPORT_BYTES);
}

function frames(payload: Uint8Array) {
  const result: DataView[] = [];
  for (let pos = 0; pos < payload.length; pos += REPORT_BYTES - 1) {
    result.push(packet(payload.slice(pos, pos + REPORT_BYTES - 1)));
  }
  return result;
}

function delimited(body: number[]) {
  return Uint8Array.from([body.length, ...body]);
}

const decode = (body: Uint8Array) => Array.from(body);

test('serializes exchanges through the channel and cleans up each listener', async () => {
  const pending: Array<() => void> = [];
  const mock = memoryPort({
    write: () =>
      new Promise<void>((resolve) => {
        pending.push(resolve);
      }),
  });
  const session = new AbortController();
  const exchange = createExchangeChannel(mock.port, session);

  const first = exchange(Uint8Array.of(1), decode, 1000);
  const second = exchange(Uint8Array.of(2), decode, 1000);
  expect(mock.writes).toHaveLength(1);
  expect(mock.checks()).toBe(1);
  expect(mock.listeners()).toBe(1);

  pending[0]();
  mock.emit(frames(delimited([1, 2]))[0]);
  expect(await first).toEqual([1, 2]);
  expect(mock.writes).toHaveLength(2);
  expect(mock.checks()).toBe(2);
  expect(mock.listeners()).toBe(1);
  expect(mock.teardowns()).toBe(1);
  expect([...mock.writes[0].slice(0, 2)]).toEqual([1, 1]);
  expect([...mock.writes[1].slice(0, 2)]).toEqual([1, 2]);

  pending[1]();
  mock.emit(frames(delimited([3, 4]))[0]);
  expect(await second).toEqual([3, 4]);
  expect(mock.listeners()).toBe(0);
  expect(mock.teardowns()).toBe(2);
  session.abort();
});

test('timeout aborts the session and rejects queued exchanges', async () => {
  const mock = memoryPort({write: () => new Promise(() => {})});
  const session = new AbortController();
  const exchange = createExchangeChannel(mock.port, session);
  const first = exchange(Uint8Array.of(1), decode, 10);
  const second = exchange(Uint8Array.of(2), decode, 10);
  const errors = await Promise.all([
    first.catch((error: Error) => error),
    second.catch((error: Error) => error),
  ]);

  for (const error of errors) {
    expect(error).toBeInstanceOf(DynamicFailure);
    expect((error as DynamicFailure).code).toBe('timedOut');
    expect((error as Error).message).toBe('HW-75 Dynamic timed out.');
  }
  expect(session.signal.aborted).toBe(true);
  expect(session.signal.reason).toBeInstanceOf(DynamicFailure);
  expect((session.signal.reason as DynamicFailure).code).toBe('timedOut');
  expect(session.signal.reason.message).toBe('HW-75 Dynamic timed out.');
  expect(mock.writes).toHaveLength(1);
  expect(mock.checks()).toBe(1);
  expect(mock.listeners()).toBe(0);
  expect(mock.teardowns()).toBe(1);
});

test('abort rejects the active exchange and tears down its listener', async () => {
  const pending = Promise.withResolvers<void>();
  const mock = memoryPort({write: () => pending.promise});
  const session = new AbortController();
  const exchange = createExchangeChannel(mock.port, session);
  const progress: number[] = [];
  const active = exchange(new Uint8Array(124), decode, 1000, (percent) =>
    progress.push(percent),
  );
  expect(mock.listeners()).toBe(1);

  const disconnected = new DynamicFailure('disconnected');
  session.abort(disconnected);
  await expect(active).rejects.toThrow('HW-75 Dynamic disconnected.');
  expect(mock.listeners()).toBe(0);
  expect(mock.teardowns()).toBe(1);

  pending.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(mock.writes).toHaveLength(1);
  expect(progress).toEqual([]);
  expect(session.signal.reason).toBe(disconnected);
  expect((session.signal.reason as DynamicFailure).code).toBe('disconnected');
  expect(session.signal.reason.message).toBe('HW-75 Dynamic disconnected.');
});

test('already-aborted sessions reject without touching the port', () => {
  const mock = memoryPort();
  const session = new AbortController();
  const reason = new DynamicFailure('disconnected');
  session.abort(reason);
  const exchange = createExchangeChannel(mock.port, session);

  let error: unknown;
  try {
    exchange(Uint8Array.of(1), decode, 1000);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBe(reason);
  expect(error).toBeInstanceOf(DynamicFailure);
  expect((error as DynamicFailure).code).toBe('disconnected');
  expect((error as DynamicFailure).message).toBe('HW-75 Dynamic disconnected.');
  expect(mock.checks()).toBe(0);
  expect(mock.writes).toHaveLength(0);
  expect(mock.listeners()).toBe(0);
});

test('writes framed chunks with progress and assembles fragmented replies', async () => {
  const body = Array.from({length: 70}, (_, index) => index % 5);
  const reply = frames(delimited(body));
  expect(reply).toHaveLength(2);
  const progress: number[] = [];
  const mock = memoryPort({
    write() {
      if (mock.writes.length === 3) {
        for (const frame of reply) mock.emit(frame);
      }
    },
  });
  const session = new AbortController();
  const exchange = createExchangeChannel(mock.port, session);

  const result = await exchange(new Uint8Array(124), decode, 1000, (percent) =>
    progress.push(percent),
  );
  expect(result).toEqual(body);
  expect(progress).toEqual([33, 66, 100]);
  expect(mock.checks()).toBe(1);
  expect(mock.writes.map((chunk) => chunk.length)).toEqual([63, 63, 63]);
  expect(mock.writes.map((chunk) => chunk[0])).toEqual([62, 62, 0]);
  expect(mock.listeners()).toBe(0);
  expect(mock.teardowns()).toBe(1);
  session.abort();
});

test('rejects filtered reports as typed invalid replies', async () => {
  const pending = Promise.withResolvers<void>();
  const mock = memoryPort({write: () => pending.promise});
  const session = new AbortController();
  const exchange = createExchangeChannel(mock.port, session);
  const active = exchange(Uint8Array.of(1), decode, 1000);

  mock.emit(null);
  await expect(active).rejects.toThrow(INVALID_REPLY);
  const error = await active.catch((caught) => caught);
  expect(error).toBeInstanceOf(DynamicFailure);
  expect((error as DynamicFailure).code).toBe('invalidReply');
  expect((error as DynamicFailure).message).toBe(INVALID_REPLY);
  expect(session.signal.aborted).toBe(true);
  expect(session.signal.reason).toBeInstanceOf(DynamicFailure);
  expect((session.signal.reason as DynamicFailure).code).toBe('invalidReply');
  expect(session.signal.reason.message).toBe(INVALID_REPLY);
  expect(mock.listeners()).toBe(0);
  expect(mock.teardowns()).toBe(1);
  pending.resolve();
});

test('rejects early reports and malformed frames as invalid replies', async () => {
  const stalled = Promise.withResolvers<void>();
  const early = memoryPort({
    write: (_fragment, index) => (index === 1 ? stalled.promise : undefined),
  });
  const earlySession = new AbortController();
  const earlyExchange = createExchangeChannel(early.port, earlySession);
  const premature = earlyExchange(new Uint8Array(124), decode, 1000);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(early.writes).toHaveLength(2);

  early.emit(frames(delimited([1, 2]))[0]);
  await expect(premature).rejects.toThrow(INVALID_REPLY);
  const earlyError = await premature.catch((caught) => caught);
  expect(earlyError).toBeInstanceOf(DynamicFailure);
  expect((earlyError as DynamicFailure).code).toBe('invalidReply');
  expect((earlyError as DynamicFailure).message).toBe(INVALID_REPLY);
  expect(earlySession.signal.reason).toBeInstanceOf(DynamicFailure);
  expect((earlySession.signal.reason as DynamicFailure).code).toBe(
    'invalidReply',
  );
  expect(earlySession.signal.reason.message).toBe(INVALID_REPLY);
  expect(early.listeners()).toBe(0);
  stalled.resolve();

  const malformed = memoryPort({write: () => new Promise(() => {})});
  const malformedSession = new AbortController();
  const malformedExchange = createExchangeChannel(
    malformed.port,
    malformedSession,
  );
  const active = malformedExchange(Uint8Array.of(1), decode, 1000);
  malformed.emit(new DataView(new ArrayBuffer(4)));
  await expect(active).rejects.toThrow(INVALID_REPLY);
  const malformedError = await active.catch((caught) => caught);
  expect(malformedError).toBeInstanceOf(DynamicFailure);
  expect((malformedError as DynamicFailure).code).toBe('invalidReply');
  expect((malformedError as DynamicFailure).message).toBe(INVALID_REPLY);
  expect(malformedSession.signal.reason).toBeInstanceOf(DynamicFailure);
  expect((malformedSession.signal.reason as DynamicFailure).code).toBe(
    'invalidReply',
  );
  expect(malformedSession.signal.reason.message).toBe(INVALID_REPLY);
  expect(malformed.listeners()).toBe(0);
  expect(malformed.teardowns()).toBe(1);
});

test('checks the port once per exchange and aborts on interface failure', async () => {
  const mock = memoryPort({
    check() {
      throw new DynamicFailure('invalidInterface');
    },
  });
  const session = new AbortController();
  const exchange = createExchangeChannel(mock.port, session);
  const first = exchange(Uint8Array.of(1), decode, 1000);
  const second = exchange(Uint8Array.of(2), decode, 1000);
  const errors = await Promise.all([
    first.catch((error: Error) => error),
    second.catch((error: Error) => error),
  ]);

  for (const error of errors) {
    expect(error).toBeInstanceOf(DynamicFailure);
    expect((error as DynamicFailure).code).toBe('invalidInterface');
    expect((error as Error).message).toBe('Invalid HW-75 Dynamic interface.');
  }
  expect(mock.checks()).toBe(1);
  expect(mock.writes).toHaveLength(0);
  expect(mock.listeners()).toBe(0);
  expect(session.signal.reason).toBeInstanceOf(DynamicFailure);
  expect((session.signal.reason as DynamicFailure).code).toBe(
    'invalidInterface',
  );
  expect(session.signal.reason.message).toBe(
    'Invalid HW-75 Dynamic interface.',
  );
});

test('clears the timeout after a successful exchange', async () => {
  const mock = memoryPort({
    write() {
      mock.emit(frames(delimited([1]))[0]);
    },
  });
  const session = new AbortController();
  const exchange = createExchangeChannel(mock.port, session);

  expect(await exchange(Uint8Array.of(1), decode, 10)).toEqual([1]);
  await new Promise((resolve) => setTimeout(resolve, 25));
  expect(session.signal.aborted).toBe(false);
  expect(mock.teardowns()).toBe(1);
});

test('starts the timeout when a queued exchange begins', async () => {
  const mock = memoryPort({
    write() {
      if (mock.writes.length === 1) {
        mock.emit(frames(delimited([1]))[0]);
        return new Promise((resolve) => setTimeout(resolve, 20));
      }
      mock.emit(frames(delimited([2]))[0]);
    },
  });
  const session = new AbortController();
  const exchange = createExchangeChannel(mock.port, session);

  const first = exchange(Uint8Array.of(1), decode, 1000);
  const second = exchange(Uint8Array.of(2), decode, 10);
  expect(await first).toEqual([1]);
  expect(await second).toEqual([2]);
  expect(session.signal.aborted).toBe(false);
});

test('decode failures abort the session and clean up', async () => {
  const mock = memoryPort({
    write() {
      mock.emit(frames(delimited([1]))[0]);
    },
  });
  const session = new AbortController();
  const exchange = createExchangeChannel(mock.port, session);

  await expect(
    exchange(
      Uint8Array.of(1),
      () => {
        throw new Error('decode failed.');
      },
      1000,
    ),
  ).rejects.toThrow('decode failed.');
  expect(session.signal.aborted).toBe(true);
  expect(session.signal.reason.message).toBe('decode failed.');
  expect(mock.listeners()).toBe(0);
  expect(mock.teardowns()).toBe(1);
});

test('write failures abort the session and clean up the listener', async () => {
  const mock = memoryPort({
    write() {
      throw new DynamicFailure('disconnected');
    },
  });
  const session = new AbortController();
  const exchange = createExchangeChannel(mock.port, session);

  const active = exchange(Uint8Array.of(1), decode, 1000);
  await expect(active).rejects.toThrow('HW-75 Dynamic disconnected.');
  const error = await active.catch((caught) => caught);
  expect(error).toBeInstanceOf(DynamicFailure);
  expect((error as DynamicFailure).code).toBe('disconnected');
  expect((error as DynamicFailure).message).toBe('HW-75 Dynamic disconnected.');
  expect(session.signal.aborted).toBe(true);
  expect(session.signal.reason).toBeInstanceOf(DynamicFailure);
  expect((session.signal.reason as DynamicFailure).code).toBe('disconnected');
  expect(session.signal.reason.message).toBe('HW-75 Dynamic disconnected.');
  expect(mock.writes).toHaveLength(1);
  expect(mock.listeners()).toBe(0);
  expect(mock.teardowns()).toBe(1);
});
