import {DragEvent, useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import type {
  DynamicDriver,
  ScreenConfig,
  ScreenConfigUpdate,
  ScreenPage,
} from 'src/utils/zmkx';
import {findVuStyle, VU_STYLES} from 'src/utils/vu-styles';
import {
  ErrorMessage,
  Field,
  FieldBody,
  Hint,
  Panel,
  Range,
  Select,
  StatusMessage,
} from './dynamic-ui';

const PAGES: ReadonlyArray<{
  value: ScreenPage;
  label: string;
  hint?: string;
}> = [
  {
    value: 0,
    label: 'Knob Functions',
    hint: 'Shows the active layer and knob functions.',
  },
  {value: 1, label: 'VU Meter'},
  {value: 2, label: 'Pet', hint: 'Shows the typing pet.'},
];

const DEFAULT_PAGE_ORDER: readonly ScreenPage[] = [0, 1, 2];
const PAGE_VU: ScreenPage = 1;

const PageBoard = styled.div<{$two: boolean}>`
  display: grid;
  grid-template-columns: ${({$two}) =>
    $two ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)'};
  gap: 12px;
  width: 100%;

  @media (max-width: 680px) {
    grid-template-columns: 1fr;
  }
`;

const PageColumn = styled.div<{$dropOver?: boolean; $muted?: boolean}>`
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

const ColumnTitle = styled.div`
  font-size: 13px;
  font-weight: 600;
  opacity: 0.8;
`;

const EmptyHint = styled.div`
  padding: 14px 6px;
  font-size: 13px;
  text-align: center;
  opacity: 0.65;
`;

const DragHandle = styled.span`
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

const PageCard = styled.div<{
  $current?: boolean;
  $dragging?: boolean;
  $dropEdge?: 'before' | 'after';
}>`
  display: grid;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid
    ${({$current}) =>
      $current ? 'var(--color_accent)' : 'var(--border_color_cell)'};
  border-radius: 6px;
  background: ${({$current}) =>
    $current ? 'var(--bg_outside-accent)' : 'transparent'};
  opacity: ${({$dragging}) => ($dragging ? 0.45 : 1)};
  box-shadow: ${({$dropEdge}) =>
    $dropEdge === 'before'
      ? 'inset 0 2px 0 var(--color_accent)'
      : $dropEdge === 'after'
        ? 'inset 0 -2px 0 var(--color_accent)'
        : 'none'};
`;

const PageHeader = styled.div<{$draggable?: boolean}>`
  display: flex;
  gap: 8px;
  align-items: center;
  min-width: 0;
  cursor: ${({$draggable}) => ($draggable ? 'grab' : 'default')};
`;

const PageTitle = styled.span`
  font-size: 14px;
  font-weight: 600;
`;

const PageMeta = styled.span`
  margin-left: auto;
  font-size: 12px;
  opacity: 0.7;
`;

const PageProps = styled.div`
  display: grid;
  gap: 10px;
  padding-top: 4px;
  border-top: 1px solid var(--border_color_cell);
`;

const DisabledRow = styled.div<{
  $draggable?: boolean;
  $dragging?: boolean;
}>`
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 8px 10px;
  border: 1px solid var(--border_color_cell);
  border-radius: 6px;
  opacity: ${({$dragging}) => ($dragging ? 0.45 : 1)};
  cursor: ${({$draggable}) => ($draggable ? 'grab' : 'default')};
`;

type Props = {
  driver: DynamicDriver;
  signal: AbortSignal;
};

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.name === 'Error'
    ? error.message
    : fallback;
}

function pageLabel(page: ScreenPage) {
  return (
    PAGES.find((candidate) => candidate.value === page)?.label ?? `Page ${page}`
  );
}

function pageHint(page: ScreenPage) {
  return PAGES.find((candidate) => candidate.value === page)?.hint ?? '';
}

export function DynamicScreenTab({driver, signal}: Props) {
  const {t} = useTranslation();
  const [config, setConfig] = useState<ScreenConfig>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [styleBusy, setStyleBusy] = useState(false);
  const [styleError, setStyleError] = useState('');
  const [layoutBusy, setLayoutBusy] = useState(false);
  const [draggingPage, setDraggingPage] = useState<ScreenPage | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    list: 'enabled' | 'disabled';
    page?: ScreenPage;
    after?: boolean;
  } | null>(null);
  const alive = useRef(true);
  const updateVersion = useRef(0);
  const pendingUpdate = useRef<ScreenConfigUpdate>({});
  const updateTimer = useRef<number>();
  const layoutBusyRef = useRef(false);

  function flushUpdate() {
    if (updateTimer.current !== undefined) {
      window.clearTimeout(updateTimer.current);
      updateTimer.current = undefined;
    }
    const update = pendingUpdate.current;
    pendingUpdate.current = {};
    if (!Object.keys(update).length || signal.aborted) return;
    const version = updateVersion.current;
    driver.screen.setConfig(update).then(
      (updated) => {
        if (
          alive.current &&
          !signal.aborted &&
          version === updateVersion.current
        ) {
          setConfig(updated);
          setError('');
        }
      },
      (err) => {
        if (alive.current && !signal.aborted) {
          setError(errorMessage(err, 'Cannot update screen settings.'));
        }
      },
    );
  }

  function queueUpdate(update: ScreenConfigUpdate, immediate = false) {
    updateVersion.current++;
    setConfig((previous) => (previous ? {...previous, ...update} : previous));
    pendingUpdate.current = {...pendingUpdate.current, ...update};
    setError('');
    if (immediate) {
      flushUpdate();
    } else if (updateTimer.current === undefined) {
      updateTimer.current = window.setTimeout(flushUpdate, 100);
    }
  }

  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    setLoading(true);
    setError('');
    setStyleBusy(false);
    setStyleError('');
    setLayoutBusy(false);
    layoutBusyRef.current = false;
    setDraggingPage(null);
    setDropTarget(null);
    (async () => {
      try {
        const next = await driver.screen.getConfig();
        if (!cancelled) setConfig(next);
      } catch (err) {
        if (!cancelled && !signal.aborted) {
          setError(errorMessage(err, 'Cannot read screen settings.'));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      alive.current = false;
      if (updateTimer.current !== undefined) {
        window.clearTimeout(updateTimer.current);
        updateTimer.current = undefined;
      }
      pendingUpdate.current = {};
    };
  }, [driver, signal]);

  async function applyVuStyle(id: number) {
    const next = VU_STYLES.find((style) => style.id === id);
    if (!next || styleBusy || signal.aborted) return;
    setStyleBusy(true);
    setStyleError('');
    try {
      await driver.screen.setVuStyle(next.id, next.program);
      if (alive.current && !signal.aborted) {
        setConfig((previous) =>
          previous ? {...previous, vuStyleId: next.id} : previous,
        );
      }
    } catch (err) {
      if (alive.current && !signal.aborted) {
        setStyleError(errorMessage(err, 'Cannot apply VU style.'));
      }
    } finally {
      if (alive.current) setStyleBusy(false);
    }
  }

  const hasPages = driver.supports('screenPages');
  const canManage = hasPages && Boolean(config) && !layoutBusy;

  async function applyLayout(
    nextEnabled: ScreenPage[],
    nextDisabled: ScreenPage[],
  ) {
    if (!hasPages || !config || layoutBusyRef.current || signal.aborted) return;
    flushUpdate();
    const version = ++updateVersion.current;
    layoutBusyRef.current = true;
    setLayoutBusy(true);
    setError('');
    try {
      const updated = await driver.screen.setConfig({
        pageOrder: [...nextEnabled, ...nextDisabled],
        pageDisabled: [...nextDisabled],
      });
      if (
        alive.current &&
        !signal.aborted &&
        version === updateVersion.current
      ) {
        setConfig(updated);
        setError('');
      }
    } catch (err) {
      if (alive.current && !signal.aborted) {
        setError(errorMessage(err, 'Cannot update screen pages.'));
      }
    } finally {
      layoutBusyRef.current = false;
      if (alive.current && !signal.aborted) setLayoutBusy(false);
    }
  }

  function resetDrag() {
    setDraggingPage(null);
    setDropTarget(null);
  }

  function dragStart(event: DragEvent<HTMLDivElement>, page: ScreenPage) {
    if (!canManage || layoutBusyRef.current) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(page));
    setDraggingPage(page);
  }

  function dropIntoEnabled(targetPage: ScreenPage | null, after: boolean) {
    if (
      !config ||
      draggingPage === null ||
      layoutBusyRef.current ||
      targetPage === draggingPage
    ) {
      resetDrag();
      return;
    }
    const enabled = config.pageOrder.filter(
      (page) => !config.pageDisabled.includes(page) && page !== draggingPage,
    );
    let index = enabled.length;
    if (targetPage !== null) {
      const targetIndex = enabled.indexOf(targetPage);
      if (targetIndex >= 0) index = targetIndex + (after ? 1 : 0);
    }
    const nextEnabled = [...enabled];
    nextEnabled.splice(index, 0, draggingPage);
    const nextDisabled = config.pageDisabled.filter(
      (page) => page !== draggingPage,
    );
    void applyLayout(nextEnabled, nextDisabled);
    resetDrag();
  }

  function dropIntoDisabled() {
    if (
      !config ||
      draggingPage === null ||
      layoutBusyRef.current ||
      config.pageDisabled.includes(draggingPage)
    ) {
      resetDrag();
      return;
    }
    const enabled = config.pageOrder.filter(
      (page) => !config.pageDisabled.includes(page),
    );
    if (enabled.length <= 1) {
      resetDrag();
      return;
    }
    const nextEnabled = enabled.filter((page) => page !== draggingPage);
    const nextDisabled = [...config.pageDisabled, draggingPage];
    void applyLayout(nextEnabled, nextDisabled);
    resetDrag();
  }

  if (loading && !config) {
    return (
      <Panel>
        <StatusMessage role="status">
          {t('Loading screen settings…')}
        </StatusMessage>
      </Panel>
    );
  }

  const supportsVuStyle = driver.supports('screenVuStyle');
  const pageOrder = config?.pageOrder ?? DEFAULT_PAGE_ORDER;
  const pageDisabled = config?.pageDisabled ?? [];
  const enabledPages = pageOrder.filter((page) => !pageDisabled.includes(page));
  const disabledPages = pageOrder.filter((page) => pageDisabled.includes(page));
  const currentPage =
    config && enabledPages.includes(config.page)
      ? config.page
      : (enabledPages[0] ?? 0);
  const selectedStyle = findVuStyle(config?.vuStyleId) ?? VU_STYLES[0];

  return (
    <Panel>
      <h2>{t('Screen')}</h2>
      <Field>
        <span>{t('Current page')}</span>
        <FieldBody>
          <Select
            value={currentPage}
            disabled={!config}
            onChange={(e) =>
              queueUpdate(
                {page: Number(e.currentTarget.value) as ScreenPage},
                true,
              )
            }
          >
            {enabledPages.map((page) => (
              <option key={page} value={page}>
                {t(pageLabel(page))}
              </option>
            ))}
          </Select>
        </FieldBody>
      </Field>
      <Field as="div">
        <span>{t('OLED pages')}</span>
        <FieldBody>
          <PageBoard $two={hasPages}>
            <PageColumn
              $dropOver={
                dropTarget?.list === 'enabled' && dropTarget.page === undefined
              }
              onDragOver={(event) => {
                if (draggingPage === null || layoutBusyRef.current) return;
                event.preventDefault();
                setDropTarget({list: 'enabled'});
              }}
              onDrop={(event) => {
                event.preventDefault();
                dropIntoEnabled(null, true);
              }}
            >
              <ColumnTitle>{t('Enabled pages')}</ColumnTitle>
              {enabledPages.map((page) => {
                const dropEdge: 'before' | 'after' | undefined =
                  dropTarget?.list === 'enabled' && dropTarget.page === page
                    ? dropTarget.after
                      ? 'after'
                      : 'before'
                    : undefined;
                return (
                  <PageCard
                    key={page}
                    $current={config?.page === page}
                    $dragging={draggingPage === page}
                    $dropEdge={dropEdge}
                  >
                    <PageHeader
                      draggable={canManage}
                      $draggable={canManage}
                      onDragStart={(event) => dragStart(event, page)}
                      onDragEnd={resetDrag}
                      onDragOver={(event) => {
                        if (draggingPage === null || layoutBusyRef.current) {
                          return;
                        }
                        event.preventDefault();
                        event.stopPropagation();
                        const rect =
                          event.currentTarget.getBoundingClientRect();
                        const after =
                          event.clientY > rect.top + rect.height / 2;
                        setDropTarget({list: 'enabled', page, after});
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        const rect =
                          event.currentTarget.getBoundingClientRect();
                        const after =
                          event.clientY > rect.top + rect.height / 2;
                        dropIntoEnabled(page, after);
                      }}
                    >
                      {hasPages && (
                        <DragHandle title={t('Drag to reorder')}>⋮⋮</DragHandle>
                      )}
                      <PageTitle>{t(pageLabel(page))}</PageTitle>
                      {config?.page === page && (
                        <PageMeta>{t('Current')}</PageMeta>
                      )}
                    </PageHeader>
                    {page === PAGE_VU ? (
                      <PageProps>
                        <Field>
                          <span>{t('Heat half-life')}</span>
                          <FieldBody>
                            <Range
                              min={100}
                              max={2000}
                              step={50}
                              value={config?.heatHalfLifeMs ?? 400}
                              disabled={!config}
                              onChange={(e) =>
                                queueUpdate({
                                  heatHalfLifeMs: e.currentTarget.valueAsNumber,
                                })
                              }
                            />
                            <output>{config?.heatHalfLifeMs ?? 400} ms</output>
                          </FieldBody>
                        </Field>
                        <Field>
                          <span>{t('WPM window')}</span>
                          <FieldBody>
                            <Range
                              min={1}
                              max={10}
                              step={1}
                              value={config?.wpmWindowS ?? 5}
                              disabled={!config}
                              onChange={(e) =>
                                queueUpdate({
                                  wpmWindowS: e.currentTarget.valueAsNumber,
                                })
                              }
                            />
                            <output>{config?.wpmWindowS ?? 5} s</output>
                          </FieldBody>
                        </Field>
                        {supportsVuStyle && (
                          <>
                            <Field>
                              <span>{t('VU style')}</span>
                              <FieldBody>
                                <Select
                                  value={selectedStyle.id}
                                  disabled={!config || styleBusy}
                                  onChange={(e) =>
                                    applyVuStyle(Number(e.currentTarget.value))
                                  }
                                >
                                  {VU_STYLES.map((style) => (
                                    <option key={style.id} value={style.id}>
                                      {t(style.name)}
                                    </option>
                                  ))}
                                </Select>
                              </FieldBody>
                            </Field>
                            <Hint>{t(selectedStyle.description)}</Hint>
                            {styleBusy && (
                              <StatusMessage role="status">
                                {t('Applying VU style…')}
                              </StatusMessage>
                            )}
                            {styleError && (
                              <ErrorMessage role="alert">
                                {t(styleError)}
                              </ErrorMessage>
                            )}
                          </>
                        )}
                      </PageProps>
                    ) : (
                      pageHint(page) && <Hint>{t(pageHint(page))}</Hint>
                    )}
                  </PageCard>
                );
              })}
              {!enabledPages.length && (
                <EmptyHint>{t('No pages enabled.')}</EmptyHint>
              )}
            </PageColumn>
            {hasPages && (
              <PageColumn
                $muted
                $dropOver={dropTarget?.list === 'disabled'}
                onDragOver={(event) => {
                  if (draggingPage === null || layoutBusyRef.current) return;
                  event.preventDefault();
                  setDropTarget({list: 'disabled'});
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  dropIntoDisabled();
                }}
              >
                <ColumnTitle>{t('Available pages')}</ColumnTitle>
                {disabledPages.map((page) => (
                  <DisabledRow
                    key={page}
                    draggable={canManage}
                    $draggable={canManage}
                    $dragging={draggingPage === page}
                    onDragStart={(event) => dragStart(event, page)}
                    onDragEnd={resetDrag}
                  >
                    <DragHandle title={t('Drag to enable')}>⋮⋮</DragHandle>
                    <PageTitle>{t(pageLabel(page))}</PageTitle>
                  </DisabledRow>
                ))}
                {!disabledPages.length && (
                  <EmptyHint>{t('Drag a page here to disable it.')}</EmptyHint>
                )}
              </PageColumn>
            )}
          </PageBoard>
          <Hint>
            {hasPages
              ? t(
                  'Drag pages between the lists to enable or disable them. Drag within Enabled pages to change their order. At least one page must stay enabled.',
                )
              : t(
                  'Long press either screen key to switch pages. Changes are saved to the keyboard.',
                )}
          </Hint>
        </FieldBody>
      </Field>
      {error && <ErrorMessage role="alert">{t(error)}</ErrorMessage>}
    </Panel>
  );
}
