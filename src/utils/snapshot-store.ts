export type SnapshotStore<Snapshot> = {
  getSnapshot(): Snapshot;
  subscribe(listener: () => void): () => void;
  update(): void;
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
