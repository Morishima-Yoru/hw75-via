import type {DynamicResource} from './dynamic-resource';
import {packKnobLayout} from './knob-domain';
import {createSnapshotStore} from './snapshot-store';
import type {WriteQueue} from './write-queue';
import type {
  DynamicDriver,
  KnobConfig,
  KnobPref,
  KnobPrefUpdate,
} from './zmkx';

export type KnobControlSnapshot = {
  readonly layoutBusy: boolean;
};

export type KnobControlOptions = {
  readonly resource: DynamicResource<KnobConfig>;
  readonly prefUpdates: WriteQueue<KnobPrefUpdate, KnobPref>;
  readonly knob: Pick<DynamicDriver['knob'], 'setLayout'>;
  readonly hasLayout: boolean;
};

export type KnobControl = {
  readonly layoutBusy: boolean;
  getSnapshot(): KnobControlSnapshot;
  subscribe(listener: () => void): () => void;
  applyLayout(
    enabled: readonly KnobPref[],
    disabled: readonly KnobPref[],
  ): Promise<KnobConfig | undefined>;
};

export function createKnobControl({
  resource,
  prefUpdates,
  knob,
  hasLayout,
}: KnobControlOptions): KnobControl {
  const layoutOperation = resource.operation({
    queue: prefUpdates,
    errorMessage: 'Cannot update knob layout.',
  });
  const store = createSnapshotStore(
    (): KnobControlSnapshot => ({layoutBusy: layoutOperation.busy}),
    (previous, next) => previous.layoutBusy === next.layoutBusy,
  );
  layoutOperation.subscribe(store.update);

  async function applyLayout(
    enabled: readonly KnobPref[],
    disabled: readonly KnobPref[],
  ) {
    if (!hasLayout || layoutOperation.busy) return undefined;
    return layoutOperation.run(() =>
      knob.setLayout(packKnobLayout(enabled, disabled)),
    );
  }

  return {
    get layoutBusy() {
      return store.getSnapshot().layoutBusy;
    },
    getSnapshot: store.getSnapshot,
    subscribe: store.subscribe,
    applyLayout,
  };
}
