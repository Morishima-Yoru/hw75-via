import {useEffect, useRef, useSyncExternalStore} from 'react';
import {isDynamicFailure} from './dynamic-failure';
import {
  createWriteQueue,
  useWriteQueue,
  type WriteQueue,
  type WriteQueueOptions,
} from './write-queue';

export type ResourceSnapshot<T> = {
  value: T | undefined;
  loading: boolean;
  error: string;
};

export type ResourceValueUpdater<T> =
  T | ((previous: T | undefined) => T | undefined);

export type LoadContext<T> = {
  setValue: (updater: ResourceValueUpdater<T>) => void;
};

export type ResourceLoader<T> = (context: LoadContext<T>) => Promise<T | void>;

export type ResourceRunOptions<T, R> = {
  errorMessage: string;
  queue?: {
    runExclusive: <Result>(
      task: () => Promise<Result>,
    ) => Promise<Result | undefined>;
  };
  apply?: (value: T | undefined, result: R) => T | undefined;
  clearError?: boolean;
  onError?: (message: string) => void;
};

export type ResourceWriteOptions<T, P extends object, R> = {
  send: (pending: P) => Promise<R>;
  merge?: (pending: P | undefined, next: P) => P;
  isEmpty?: (pending: P) => boolean;
  shouldFlushBefore?: (pending: P, next: P) => boolean;
  optimistic?: (value: T | undefined, pending: P) => T | undefined;
  confirmed?: (value: T | undefined, result: R) => T | undefined;
  clearError?: boolean;
  errorMessage: string;
};

export type DynamicResource<T> = {
  readonly value: T | undefined;
  readonly loading: boolean;
  readonly error: string;
  getSnapshot(): ResourceSnapshot<T>;
  subscribe(listener: () => void): () => void;
  getSignal(): AbortSignal | undefined;
  begin(): void;
  stop(): void;
  isAlive(): boolean;
  isActive(): boolean;
  setValue(updater: ResourceValueUpdater<T>): void;
  setError(message: string): void;
  clearError(): void;
  load(
    loader: ResourceLoader<T> | undefined,
    errorMessage: string,
  ): Promise<void>;
  run<R>(
    task: () => Promise<R>,
    options: ResourceRunOptions<T, R>,
  ): Promise<R | undefined>;
  write<P extends object, R>(
    options: ResourceWriteOptions<T, P, R>,
  ): WriteQueue<P, R>;
  addInvalidator(invalidate: () => void): () => void;
};

export type DynamicResourceOptions = {
  signal?: AbortSignal;
  getSignal?: () => AbortSignal | undefined;
  initialLoading?: boolean;
};

export type UseDynamicResourceOptions<T> = {
  signal: AbortSignal;
  deps: readonly unknown[];
  load?: ResourceLoader<T>;
  loadError?: string;
  initialLoading?: boolean;
};

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error &&
    (error.name === 'Error' || isDynamicFailure(error))
    ? error.message
    : fallback;
}

function mergeUpdates<P extends object>(pending: P | undefined, next: P): P {
  return {...pending, ...next};
}

function optimisticMerge<T, P extends object>(
  value: T | undefined,
  pending: P,
): T | undefined {
  return value === undefined
    ? undefined
    : ({...(value as object), ...pending} as unknown as T);
}

function replaceValue<T, R>(_value: T | undefined, result: R): T | undefined {
  return result as unknown as T | undefined;
}

function writeQueueOptions<T, P extends object, R>(
  resource: DynamicResource<T>,
  options: ResourceWriteOptions<T, P, R>,
): Omit<WriteQueueOptions<P, R>, 'signal' | 'delayMs'> {
  const merge: (pending: P | undefined, next: P) => P =
    options.merge ?? mergeUpdates;
  const isEmpty: (pending: P) => boolean =
    options.isEmpty ?? ((pending) => Object.keys(pending).length === 0);
  const optimistic: (value: T | undefined, pending: P) => T | undefined =
    options.optimistic ?? optimisticMerge;
  const confirmed: (value: T | undefined, result: R) => T | undefined =
    options.confirmed ?? replaceValue;

  return {
    send: options.send,
    merge,
    isEmpty,
    shouldFlushBefore: options.shouldFlushBefore,
    onQueue: (pending) => {
      resource.setValue((value) => optimistic(value, pending));
      if (options.clearError) resource.clearError();
    },
    onSuccess: (result) => {
      resource.setValue((value) => confirmed(value, result));
      if (options.clearError) resource.clearError();
    },
    onError: (error) => {
      if (!resource.isAlive()) return;
      resource.setError(errorMessage(error, options.errorMessage));
    },
  };
}

export function createDynamicResource<T>(
  options: DynamicResourceOptions = {},
): DynamicResource<T> {
  let snapshot: ResourceSnapshot<T> = {
    value: undefined,
    loading: options.initialLoading ?? true,
    error: '',
  };
  const listeners = new Set<() => void>();
  const invalidators = new Set<() => void>();
  let alive = true;
  let loadToken = 0;
  const readSignal = options.getSignal ?? (() => options.signal);

  function update(patch: Partial<ResourceSnapshot<T>>) {
    const next = {...snapshot, ...patch};
    if (
      next.value === snapshot.value &&
      next.loading === snapshot.loading &&
      next.error === snapshot.error
    ) {
      return;
    }
    snapshot = next;
    for (const listener of [...listeners]) listener();
  }

  function setValue(updater: ResourceValueUpdater<T>) {
    const previous = snapshot.value;
    const next =
      typeof updater === 'function'
        ? (updater as (value: T | undefined) => T | undefined)(previous)
        : updater;
    update({value: next});
  }

  function setError(message: string) {
    update({error: message});
  }

  function clearError() {
    update({error: ''});
  }

  function isAlive() {
    return alive;
  }

  function isActive() {
    return alive && !readSignal()?.aborted;
  }

  async function load(
    loader: ResourceLoader<T> | undefined,
    loadError: string,
  ): Promise<void> {
    const token = ++loadToken;
    if (!loader) {
      update({value: undefined, loading: false, error: ''});
      return;
    }
    update({loading: true, error: ''});
    try {
      const result = await loader({
        setValue: (updater) => {
          if (token === loadToken) setValue(updater);
        },
      });
      if (token !== loadToken) return;
      if (result !== undefined) setValue(result);
    } catch (error) {
      if (token !== loadToken) return;
      if (readSignal()?.aborted) return;
      setError(errorMessage(error, loadError));
    } finally {
      if (token === loadToken) update({loading: false});
    }
  }

  async function run<R>(
    task: () => Promise<R>,
    runOptions: ResourceRunOptions<T, R>,
  ): Promise<R | undefined> {
    try {
      const result = runOptions.queue
        ? await runOptions.queue.runExclusive(task)
        : await task();
      if (result === undefined) return undefined;
      if (!isActive()) return undefined;
      setValue((value) =>
        runOptions.apply
          ? runOptions.apply(value, result)
          : (result as unknown as T),
      );
      if (runOptions.clearError) clearError();
      return result;
    } catch (error) {
      if (!isActive()) return undefined;
      const message = errorMessage(error, runOptions.errorMessage);
      if (runOptions.onError) runOptions.onError(message);
      else setError(message);
      return undefined;
    }
  }

  function addInvalidator(invalidate: () => void) {
    invalidators.add(invalidate);
    return () => {
      invalidators.delete(invalidate);
    };
  }

  const resource: DynamicResource<T> = {
    get value() {
      return snapshot.value;
    },
    get loading() {
      return snapshot.loading;
    },
    get error() {
      return snapshot.error;
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSignal: () => readSignal(),
    begin() {
      alive = true;
    },
    stop() {
      alive = false;
      loadToken++;
      for (const invalidate of [...invalidators]) invalidate();
    },
    isAlive,
    isActive,
    setValue,
    setError,
    clearError,
    load,
    run,
    addInvalidator,
    write: <P extends object, R>(
      writeOptions: ResourceWriteOptions<T, P, R>,
    ) => {
      const queue = createWriteQueue({
        ...writeQueueOptions(resource, writeOptions),
        signal: readSignal(),
      });
      invalidators.add(queue.invalidate);
      return queue;
    },
  };

  return resource;
}

export function useDynamicResource<T>(
  options: UseDynamicResourceOptions<T>,
): DynamicResource<T> {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const resourceRef = useRef<DynamicResource<T> | null>(null);
  if (!resourceRef.current) {
    resourceRef.current = createDynamicResource<T>({
      getSignal: () => optionsRef.current.signal,
      initialLoading: options.initialLoading,
    });
  }
  const resource = resourceRef.current;
  useSyncExternalStore(resource.subscribe, resource.getSnapshot);
  const deps = options.deps;

  useEffect(() => {
    resource.begin();
    void resource.load(
      optionsRef.current.load,
      optionsRef.current.loadError ?? '',
    );
    return () => resource.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resource, ...deps]);

  return resource;
}

export function useResourceWrite<T, P extends object, R>(
  resource: DynamicResource<T>,
  options: ResourceWriteOptions<T, P, R>,
): WriteQueue<P, R> {
  const queue = useWriteQueue<P, R>({
    ...writeQueueOptions(resource, options),
    signal: resource.getSignal(),
  });

  useEffect(() => resource.addInvalidator(queue.invalidate), [resource, queue]);

  return queue;
}
