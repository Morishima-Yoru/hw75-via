import type {DynamicOperation, DynamicResource} from './dynamic-resource';
import {isScreenPageLayoutValid, packScreenPages} from './screen-pages';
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
  const listeners = new Set<() => void>();
  let snapshot: ScreenControlSnapshot = {
    vuStyleBusy: false,
    layoutBusy: false,
  };

  function sync() {
    const vuStyleBusy = styleOperation.busy;
    const layoutBusy = layoutOperation.busy;
    if (
      vuStyleBusy === snapshot.vuStyleBusy &&
      layoutBusy === snapshot.layoutBusy
    ) {
      return;
    }
    snapshot = {vuStyleBusy, layoutBusy};
    for (const listener of [...listeners]) listener();
  }

  styleOperation.subscribe(sync);
  layoutOperation.subscribe(sync);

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
      return snapshot.vuStyleBusy;
    },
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
    applyVuStyle,
    applyLayout,
  };
}
