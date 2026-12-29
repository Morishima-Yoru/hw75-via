import {useRef} from 'react';

export type WriteQueueOptions<TPending, TResult> = {
  send: (pending: TPending) => Promise<TResult>;
  merge: (pending: TPending | undefined, next: TPending) => TPending;
  isActive: () => boolean;
  isEmpty?: (pending: TPending) => boolean;
  onQueue?: (pending: TPending) => void;
  onSuccess: (result: TResult) => void;
  onError: (error: unknown) => void;
  flushBefore?: (pending: TPending, next: TPending) => boolean;
  delayMs?: number;
};

export type WriteQueue<TPending, TResult> = {
  queue: (next: TPending, immediate?: boolean) => void;
  flush: () => void;
  invalidate: () => number;
  isCurrent: (version: number) => boolean;
};

export function createWriteQueue<TPending, TResult>(
  options: WriteQueueOptions<TPending, TResult>,
): WriteQueue<TPending, TResult> {
  let pending: TPending | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let version = 0;
  const delayMs = options.delayMs ?? 100;

  function clearTimer() {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  function flush() {
    clearTimer();
    const next = pending;
    pending = undefined;
    if (next === undefined) return;
    if (options.isEmpty?.(next)) return;
    if (!options.isActive()) return;
    const requestVersion = version;
    options.send(next).then(
      (result) => {
        if (options.isActive() && requestVersion === version) {
          options.onSuccess(result);
        }
      },
      (error) => {
        if (options.isActive()) {
          options.onError(error);
        }
      },
    );
  }

  function queue(next: TPending, immediate = false) {
    if (pending !== undefined && options.flushBefore?.(pending, next)) {
      flush();
    }
    version++;
    options.onQueue?.(next);
    pending = options.merge(pending, next);
    if (immediate) {
      flush();
    } else if (timer === undefined) {
      timer = setTimeout(flush, delayMs);
    }
  }

  function invalidate() {
    clearTimer();
    pending = undefined;
    return ++version;
  }

  function isCurrent(current: number) {
    return current === version;
  }

  return {queue, flush, invalidate, isCurrent};
}

export function useWriteQueue<TPending, TResult>(
  options: WriteQueueOptions<TPending, TResult>,
): WriteQueue<TPending, TResult> {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const queueRef = useRef<WriteQueue<TPending, TResult> | null>(null);

  if (!queueRef.current) {
    queueRef.current = createWriteQueue({
      send: (pending) => optionsRef.current.send(pending),
      merge: (pending, next) => optionsRef.current.merge(pending, next),
      isEmpty: (pending) => optionsRef.current.isEmpty?.(pending) ?? false,
      isActive: () => optionsRef.current.isActive(),
      onQueue: (next) => optionsRef.current.onQueue?.(next),
      onSuccess: (result) => optionsRef.current.onSuccess(result),
      onError: (error) => optionsRef.current.onError(error),
      flushBefore: (pending, next) =>
        optionsRef.current.flushBefore?.(pending, next) ?? false,
      delayMs: options.delayMs,
    });
  }

  return queueRef.current;
}
