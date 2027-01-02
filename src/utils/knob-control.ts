import type {DynamicResource} from './dynamic-resource';
import {packKnobLayout} from './knob-domain';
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
  const listeners = new Set<() => void>();
  let snapshot: KnobControlSnapshot = {layoutBusy: false};

  layoutOperation.subscribe(() => {
    const layoutBusy = layoutOperation.busy;
    if (layoutBusy === snapshot.layoutBusy) return;
    snapshot = {layoutBusy};
    for (const listener of [...listeners]) listener();
  });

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
      return snapshot.layoutBusy;
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    applyLayout,
  };
}
