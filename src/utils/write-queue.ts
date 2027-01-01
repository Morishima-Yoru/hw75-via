import {useEffect, useRef} from 'react';

export type WriteQueueOptions<TPending, TResult> = {
  send: (pending: TPending) => Promise<TResult>;
  merge: (pending: TPending | undefined, next: TPending) => TPending;
  signal?: AbortSignal;
  isEmpty?: (pending: TPending) => boolean;
  onQueue?: (pending: TPending) => void;
  onSuccess: (result: TResult) => void;
  onError: (error: unknown) => void;
  key?: (pending: TPending) => unknown;
  shouldFlushBefore?: (pending: TPending, next: TPending) => boolean;
  delayMs?: number;
};

export type WriteQueue<TPending, TResult> = {
  readonly busy: boolean;
  queue: (next: TPending, immediate?: boolean) => void;
  flush: () => void;
  invalidate: () => void;
  runExclusive: <T>(task: () => Promise<T>) => Promise<T | undefined>;
};

type WriteQueueCoreOptions<TPending, TResult> = Omit<
  WriteQueueOptions<TPending, TResult>,
  'signal' | 'delayMs'
> & {
  isActive: () => boolean;
  delayMs: () => number;
};

const DEFAULT_DELAY_MS = 100;

type InFlightRequest<TPending> = {
  pending: TPending;
  key: unknown;
  stale: boolean;
};

function createQueueCore<TPending, TResult>(
  options: WriteQueueCoreOptions<TPending, TResult>,
): WriteQueue<TPending, TResult> {
  let pending: TPending | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let version = 0;
  let exclusiveRuns = 0;
  const inFlight = new Set<InFlightRequest<TPending>>();

  function clearTimer() {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  function sameKey(
    request: InFlightRequest<TPending>,
    next: TPending,
  ): boolean {
    if (options.key) return request.key === options.key(next);
    if (options.shouldFlushBefore) {
      return (
        !options.shouldFlushBefore(request.pending, next) &&
        !options.shouldFlushBefore(next, request.pending)
      );
    }
    return true;
  }

  function staleInFlight(next?: TPending) {
    for (const request of [...inFlight]) {
      if (next === undefined || sameKey(request, next)) {
        request.stale = true;
        inFlight.delete(request);
      }
    }
  }

  function flush() {
    clearTimer();
    const next = pending;
    pending = undefined;
    if (next === undefined) return;
    if (options.isEmpty?.(next)) return;
    if (!options.isActive()) return;
    const request: InFlightRequest<TPending> = {
      pending: next,
      key: options.key?.(next),
      stale: false,
    };
    inFlight.add(request);
    let response: Promise<TResult>;
    try {
      response = options.send(next);
    } catch (error) {
      response = Promise.reject(error);
    }
    response.then(
      (result) => {
        inFlight.delete(request);
        if (options.isActive() && !request.stale) {
          options.onSuccess(result);
        }
      },
      (error) => {
        inFlight.delete(request);
        if (options.isActive()) {
          options.onError(error);
        }
      },
    );
  }

  function queue(next: TPending, immediate = false) {
    if (pending !== undefined && options.shouldFlushBefore?.(pending, next)) {
      flush();
    }
    staleInFlight(next);
    version++;
    options.onQueue?.(next);
    pending = options.merge(pending, next);
    if (immediate) {
      flush();
    } else if (timer === undefined) {
      timer = setTimeout(flush, options.delayMs());
    }
  }

  function invalidate() {
    clearTimer();
    pending = undefined;
    version++;
    staleInFlight();
  }

  async function runExclusive<T>(
    task: () => Promise<T>,
  ): Promise<T | undefined> {
    if (!options.isActive()) return undefined;
    const requestVersion = ++version;
    staleInFlight();
    exclusiveRuns++;
    try {
      flush();
      const result = await task();
      return options.isActive() && requestVersion === version
        ? result
        : undefined;
    } catch (error) {
      if (options.isActive() && requestVersion === version) throw error;
      return undefined;
    } finally {
      exclusiveRuns--;
    }
  }

  return {
    get busy() {
      return pending !== undefined || inFlight.size > 0 || exclusiveRuns > 0;
    },
    queue,
    flush,
    invalidate,
    runExclusive,
  };
}

export function createWriteQueue<TPending, TResult>(
  options: WriteQueueOptions<TPending, TResult>,
): WriteQueue<TPending, TResult> {
  return createQueueCore({
    send: options.send,
    merge: options.merge,
    isEmpty: options.isEmpty,
    onQueue: options.onQueue,
    onSuccess: options.onSuccess,
    onError: options.onError,
    key: options.key,
    shouldFlushBefore: options.shouldFlushBefore,
    isActive: () => !options.signal?.aborted,
    delayMs: () => options.delayMs ?? DEFAULT_DELAY_MS,
  });
}

export function useWriteQueue<TPending, TResult>(
  options: WriteQueueOptions<TPending, TResult>,
): WriteQueue<TPending, TResult> {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const mounted = useRef(true);
  const queueRef = useRef<WriteQueue<TPending, TResult> | null>(null);

  if (!queueRef.current) {
    queueRef.current = createQueueCore({
      send: (pending) => optionsRef.current.send(pending),
      merge: (pending, next) => optionsRef.current.merge(pending, next),
      isEmpty: (pending) => optionsRef.current.isEmpty?.(pending) ?? false,
      onQueue: (next) => optionsRef.current.onQueue?.(next),
      onSuccess: (result) => optionsRef.current.onSuccess(result),
      onError: (error) => optionsRef.current.onError(error),
      key: options.key
        ? (pending) => optionsRef.current.key?.(pending)
        : undefined,
      shouldFlushBefore: (pending, next) =>
        optionsRef.current.shouldFlushBefore?.(pending, next) ?? false,
      isActive: () => mounted.current && !optionsRef.current.signal?.aborted,
      delayMs: () => optionsRef.current.delayMs ?? DEFAULT_DELAY_MS,
    });
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queueRef.current?.invalidate();
    };
  }, []);

  return queueRef.current;
}
