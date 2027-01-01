import {DynamicFailure} from './dynamic-failure';
import type {Exchange} from './zmkx-driver';
import {reports, replyBuffer} from './zmkx-wire';

/**
 * Narrow transport port for the dynamic exchange channel.
 *
 * `write` sends one 63-byte report fragment and must not deliver inbound
 * reports synchronously before it settles. `subscribe` delivers inbound
 * report payloads and returns a cleanup function; `null` marks a report
 * that matched the transport but not the protocol (wrong device or report
 * id) and is rejected as an invalid reply.
 */
export type ExchangePort = {
  /** Checks the port once before each exchange's chunks are written. */
  check(): void;
  /** Writes one 63-byte report fragment. */
  write(fragment: Uint8Array): Promise<void>;
  subscribe(onReport: (report: DataView | null) => void): () => void;
};

export function createExchangeChannel(
  port: ExchangePort,
  session: AbortController,
): Exchange {
  const {signal} = session;

  async function performExchange<T>(
    request: Uint8Array,
    decode: (body: Uint8Array) => T,
    timeoutMs: number,
    progress?: (percent: number) => void,
  ): Promise<T> {
    signal.throwIfAborted();
    const listeners = new AbortController();
    const options = {signal: listeners.signal};
    const timer = setTimeout(
      () => session.abort(new DynamicFailure('timedOut')),
      timeoutMs,
    );
    const cancelled = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), options);
    });
    let awaitingReply = false;
    const append = replyBuffer();
    const reply = new Promise<Uint8Array>((resolve, reject) => {
      const unsubscribe = port.subscribe((report) => {
        try {
          if (!awaitingReply || !report)
            throw new DynamicFailure('invalidReply');
          const body = append(report);
          if (body) resolve(body);
        } catch (error) {
          reject(error);
        }
      });
      listeners.signal.addEventListener('abort', unsubscribe, {once: true});
    });

    async function send() {
      port.check();
      const chunks = Array.from(reports(request));
      for (const [index, chunk] of chunks.entries()) {
        signal.throwIfAborted();
        awaitingReply = index === chunks.length - 1;
        await port.write(chunk);
        signal.throwIfAborted();
        progress?.(Math.floor(((index + 1) * 100) / chunks.length));
      }
    }

    try {
      // The last send can still be pending when the input event fires.
      const [body] = await Promise.race([
        cancelled,
        Promise.all([reply, send()]),
      ]);
      signal.throwIfAborted();
      return decode(body);
    } catch (error) {
      session.abort(error);
      throw error;
    } finally {
      clearTimeout(timer);
      listeners.abort();
    }
  }

  let active = false;
  const queue: Array<() => void> = [];
  function pump() {
    if (active || !queue.length) return;
    active = true;
    queue.shift()!();
  }
  function next() {
    active = false;
    pump();
  }
  return (request, decode, timeoutMs, progress) => {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      queue.push(() => {
        if (signal.aborted) {
          reject(signal.reason);
          next();
          return;
        }
        performExchange(request, decode, timeoutMs, progress).then(
          (value) => {
            resolve(value);
            next();
          },
          (error) => {
            reject(error);
            next();
          },
        );
      });
      pump();
    });
  };
}
