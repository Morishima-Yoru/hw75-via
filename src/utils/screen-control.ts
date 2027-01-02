import type {DynamicOperation, DynamicResource} from './dynamic-resource';
import {isScreenPageLayoutValid, packScreenPages} from './screen-pages';
import {createSnapshotStore} from './snapshot-store';
import {findVuStyle} from './vu-styles';
import type {WriteQueue} from './write-queue';
import type {
  DynamicDriver,
  ScreenConfig,
  ScreenConfigUpdate,
  ScreenPage,
} from './zmkx';

export type ScreenControlSnapshot = {
  readonly vuStyleBusy: boolean;
  readonly layoutBusy: boolean;
};

export type ScreenControlOptions = {
  readonly resource: DynamicResource<ScreenConfig>;
  readonly updates: WriteQueue<ScreenConfigUpdate, ScreenConfig>;
  readonly screen: Pick<DynamicDriver['screen'], 'setConfig' | 'setVuStyle'>;
  readonly hasPages: boolean;
};

export type ScreenControl = {
  readonly vuStyleBusy: boolean;
  readonly layoutBusy: boolean;
  getSnapshot(): ScreenControlSnapshot;
  subscribe(listener: () => void): () => void;
  applyVuStyle(id: number): Promise<number | undefined>;
  applyLayout(
    enabled: readonly ScreenPage[],
    disabled: readonly ScreenPage[],
  ): Promise<ScreenConfig | undefined>;
};

export function createScreenControl({
  resource,
  updates,
  screen,
  hasPages,
}: ScreenControlOptions): ScreenControl {
  const styleOperation: DynamicOperation<ScreenConfig> = resource.operation({
    queue: updates,
    errorMessage: 'Cannot apply VU style.',
  });
  const layoutOperation = resource.operation({
    queue: updates,
    errorMessage: 'Cannot update screen pages.',
    clearError: true,
  });
  const store = createSnapshotStore(
    (): ScreenControlSnapshot => ({
      vuStyleBusy: styleOperation.busy,
      layoutBusy: layoutOperation.busy,
    }),
    (previous, next) =>
      previous.vuStyleBusy === next.vuStyleBusy &&
      previous.layoutBusy === next.layoutBusy,
  );
  styleOperation.subscribe(store.update);
  layoutOperation.subscribe(store.update);

  async function applyVuStyle(id: number) {
    const next = findVuStyle(id);
    if (!next) return undefined;
    return styleOperation.run(() => screen.setVuStyle(next.id, next.program), {
      apply: (value) => (value ? {...value, vuStyleId: next.id} : value),
    });
  }

  async function applyLayout(
    enabled: readonly ScreenPage[],
    disabled: readonly ScreenPage[],
  ) {
    if (!hasPages) return undefined;
    if (!isScreenPageLayoutValid(enabled)) return undefined;
    return layoutOperation.run(() =>
      screen.setConfig(packScreenPages(enabled, disabled)),
    );
  }

  return {
    get vuStyleBusy() {
      return store.getSnapshot().vuStyleBusy;
    },
    get layoutBusy() {
      return store.getSnapshot().layoutBusy;
    },
    getSnapshot: store.getSnapshot,
    subscribe: store.subscribe,
    applyVuStyle,
    applyLayout,
  };
}
