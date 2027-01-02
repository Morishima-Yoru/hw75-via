export type SnapshotStore<Snapshot> = {
  getSnapshot(): Snapshot;
  subscribe(listener: () => void): () => void;
  update(): void;
};

export type BusyOperation = {
  readonly busy: boolean;
  subscribe(listener: () => void): () => void;
};

export function createSnapshotStore<Snapshot>(
  read: () => Snapshot,
  same: (previous: Snapshot, next: Snapshot) => boolean,
): SnapshotStore<Snapshot> {
  let snapshot = read();
  const listeners = new Set<() => void>();

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    update() {
      const next = read();
      if (same(snapshot, next)) return;
      snapshot = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

export function createBusySnapshotStore<K extends string>(
  operations: Record<K, BusyOperation>,
): SnapshotStore<Record<K, boolean>> {
  const keys = Object.keys(operations) as K[];
  const store = createSnapshotStore(
    () => {
      const snapshot = {} as Record<K, boolean>;
      for (const key of keys) snapshot[key] = operations[key].busy;
      return snapshot;
    },
    (previous, next) => keys.every((key) => previous[key] === next[key]),
  );
  for (const key of keys) {
    operations[key].subscribe(store.update);
  }
  return store;
}
