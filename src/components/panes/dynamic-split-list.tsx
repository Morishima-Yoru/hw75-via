import {DragEvent, Fragment, useState, type ReactNode} from 'react';
import styled from 'styled-components';
import {
  moveSplitListItem,
  type SplitListDestination,
  type SplitListKey,
} from 'src/utils/split-list';

const SplitBoard = styled.div<{$two: boolean}>`
  display: grid;
  grid-template-columns: ${({$two}) =>
    $two ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)'};
  gap: 12px;
  width: 100%;

  @media (max-width: 680px) {
    grid-template-columns: 1fr;
  }
`;

const SplitColumn = styled.div<{$dropOver?: boolean; $muted?: boolean}>`
  display: grid;
  align-content: start;
  gap: 8px;
  min-height: 112px;
  padding: 10px;
  border: 1px dashed
    ${({$dropOver}) =>
      $dropOver ? 'var(--color_accent)' : 'var(--border_color_cell)'};
  border-radius: 8px;
  background: ${({$dropOver, $muted}) =>
    $dropOver
      ? 'var(--bg_outside-accent)'
      : $muted
        ? 'var(--bg_outside-accent)'
        : 'transparent'};
`;

const SplitColumnTitle = styled.div`
  font-size: 13px;
  font-weight: 600;
  opacity: 0.8;
`;

const SplitEmptyHint = styled.div`
  padding: 14px 6px;
  font-size: 13px;
  text-align: center;
  opacity: 0.65;
`;

export const SplitDragHandle = styled.span`
  padding: 0 2px;
  font-size: 16px;
  line-height: 1;
  opacity: 0.55;
  cursor: grab;
  user-select: none;

  &:active {
    cursor: grabbing;
  }
`;

export type SplitListDragProps = {
  draggable: boolean;
  onDragStart: (event: DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
  onDragOver?: (event: DragEvent<HTMLDivElement>) => void;
  onDrop?: (event: DragEvent<HTMLDivElement>) => void;
};

export type SplitListItemState = {
  dragging: boolean;
  dropEdge?: 'before' | 'after';
  dragProps: SplitListDragProps;
};

type SplitListLabels = {
  enabled: ReactNode;
  disabled: ReactNode;
  emptyEnabled: ReactNode;
  emptyDisabled: ReactNode;
};

type SplitListProps<T> = {
  enabled: readonly T[];
  disabled: readonly T[];
  getId: (item: T) => SplitListKey;
  canDrag: boolean;
  showDisabled?: boolean;
  minEnabled?: number;
  labels: SplitListLabels;
  renderEnabled: (item: T, state: SplitListItemState) => ReactNode;
  renderDisabled: (item: T, state: SplitListItemState) => ReactNode;
  onCommit: (enabled: T[], disabled: T[]) => void;
};

type DropTarget =
  {list: 'enabled'; key?: SplitListKey; after?: boolean} | {list: 'disabled'};

export function SplitList<T>({
  enabled,
  disabled,
  getId,
  canDrag,
  showDisabled = true,
  minEnabled = 0,
  labels,
  renderEnabled,
  renderDisabled,
  onCommit,
}: SplitListProps<T>) {
  const [draggingKey, setDraggingKey] = useState<SplitListKey | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  function resetDrag() {
    setDraggingKey(null);
    setDropTarget(null);
  }

  function commit(destination: SplitListDestination) {
    if (draggingKey === null || !canDrag) {
      resetDrag();
      return;
    }

    const next = moveSplitListItem(
      {enabled, disabled},
      getId,
      draggingKey,
      destination,
      {minEnabled},
    );
    resetDrag();

    if (next) {
      onCommit(next.enabled, next.disabled);
    }
  }

  function dragStart(event: DragEvent<HTMLDivElement>, key: SplitListKey) {
    if (!canDrag) {
      event.preventDefault();
      return;
    }

    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(key));
    setDraggingKey(key);
  }

  function dragOverEnabled(
    event: DragEvent<HTMLDivElement>,
    key: SplitListKey,
  ) {
    if (draggingKey === null || !canDrag) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const after = event.clientY > rect.top + rect.height / 2;
    setDropTarget({list: 'enabled', key, after});
  }

  function dropEnabled(event: DragEvent<HTMLDivElement>, key: SplitListKey) {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const after = event.clientY > rect.top + rect.height / 2;
    commit({list: 'enabled', targetKey: key, after});
  }

  function dragPropsFor(
    list: 'enabled' | 'disabled',
    key: SplitListKey,
  ): SplitListDragProps {
    const dragProps: SplitListDragProps = {
      draggable: canDrag,
      onDragStart: (event) => dragStart(event, key),
      onDragEnd: resetDrag,
    };

    if (list === 'enabled') {
      dragProps.onDragOver = (event) => dragOverEnabled(event, key);
      dragProps.onDrop = (event) => dropEnabled(event, key);
    }

    return dragProps;
  }

  function stateFor(
    list: 'enabled' | 'disabled',
    key: SplitListKey,
  ): SplitListItemState {
    const dropEdge =
      list === 'enabled' &&
      dropTarget?.list === 'enabled' &&
      dropTarget.key === key
        ? dropTarget.after
          ? 'after'
          : 'before'
        : undefined;

    return {
      dragging: draggingKey === key,
      dropEdge,
      dragProps: dragPropsFor(list, key),
    };
  }

  return (
    <SplitBoard $two={showDisabled}>
      <SplitColumn
        $dropOver={
          dropTarget?.list === 'enabled' && dropTarget.key === undefined
        }
        onDragOver={(event) => {
          if (draggingKey === null || !canDrag) return;
          event.preventDefault();
          setDropTarget({list: 'enabled'});
        }}
        onDrop={(event) => {
          event.preventDefault();
          commit({list: 'enabled', targetKey: null, after: true});
        }}
      >
        <SplitColumnTitle>{labels.enabled}</SplitColumnTitle>
        {enabled.map((item) => {
          const key = getId(item);
          return (
            <Fragment key={String(key)}>
              {renderEnabled(item, stateFor('enabled', key))}
            </Fragment>
          );
        })}
        {!enabled.length && (
          <SplitEmptyHint>{labels.emptyEnabled}</SplitEmptyHint>
        )}
      </SplitColumn>
      {showDisabled && (
        <SplitColumn
          $muted
          $dropOver={dropTarget?.list === 'disabled'}
          onDragOver={(event) => {
            if (draggingKey === null || !canDrag) return;
            event.preventDefault();
            setDropTarget({list: 'disabled'});
          }}
          onDrop={(event) => {
            event.preventDefault();
            commit({list: 'disabled'});
          }}
        >
          <SplitColumnTitle>{labels.disabled}</SplitColumnTitle>
          {disabled.map((item) => {
            const key = getId(item);
            return (
              <Fragment key={String(key)}>
                {renderDisabled(item, stateFor('disabled', key))}
              </Fragment>
            );
          })}
          {!disabled.length && (
            <SplitEmptyHint>{labels.emptyDisabled}</SplitEmptyHint>
          )}
        </SplitColumn>
      )}
    </SplitBoard>
  );
}
