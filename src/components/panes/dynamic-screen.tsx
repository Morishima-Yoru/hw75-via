import {useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import type {
  DynamicDriver,
  ScreenConfig,
  ScreenConfigUpdate,
  ScreenPage,
} from 'src/utils/zmkx';
import {SCREEN_LIMITS, SCREEN_PAGES} from 'src/utils/zmkx-protocol';
import {findVuStyle, VU_STYLES} from 'src/utils/vu-styles';
import {useWriteQueue} from 'src/utils/write-queue';
import {SplitDragHandle, SplitList} from './dynamic-split-list';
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

const PAGE_VU: ScreenPage = 1;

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
  const alive = useRef(true);
  const layoutBusyRef = useRef(false);
  const updates = useWriteQueue<ScreenConfigUpdate, ScreenConfig>({
    send: (update) => driver.screen.setConfig(update),
    merge: (pending, next) => ({...(pending ?? {}), ...next}),
    isEmpty: (update) => Object.keys(update).length === 0,
    isActive: () => alive.current && !signal.aborted,
    onQueue: (update) => {
      setConfig((previous) => (previous ? {...previous, ...update} : previous));
      setError('');
    },
    onSuccess: (updated) => {
      setConfig(updated);
      setError('');
    },
    onError: (err) => {
      setError(errorMessage(err, 'Cannot update screen settings.'));
    },
  });

  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    setLoading(true);
    setError('');
    setStyleBusy(false);
    setStyleError('');
    setLayoutBusy(false);
    layoutBusyRef.current = false;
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
      updates.invalidate();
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
    updates.flush();
    const version = updates.invalidate();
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
        updates.isCurrent(version)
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
  const pageOrder = config?.pageOrder ?? SCREEN_PAGES;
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
              updates.queue(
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
          <SplitList
            enabled={enabledPages}
            disabled={disabledPages}
            getId={(page) => page}
            canDrag={canManage}
            showDisabled={hasPages}
            minEnabled={1}
            labels={{
              enabled: t('Enabled pages'),
              disabled: t('Available pages'),
              emptyEnabled: t('No pages enabled.'),
              emptyDisabled: t('Drag a page here to disable it.'),
            }}
            onCommit={(nextEnabled, nextDisabled) => {
              void applyLayout(nextEnabled, nextDisabled);
            }}
            renderEnabled={(page, state) => (
              <PageCard
                $current={config?.page === page}
                $dragging={state.dragging}
                $dropEdge={state.dropEdge}
              >
                <PageHeader {...state.dragProps} $draggable={canManage}>
                  {hasPages && (
                    <SplitDragHandle title={t('Drag to reorder')}>
                      ⋮⋮
                    </SplitDragHandle>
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
                          min={SCREEN_LIMITS.heatHalfLifeMs.min}
                          max={SCREEN_LIMITS.heatHalfLifeMs.max}
                          step={SCREEN_LIMITS.heatHalfLifeMs.step}
                          value={
                            config?.heatHalfLifeMs ??
                            SCREEN_LIMITS.heatHalfLifeMs.default
                          }
                          disabled={!config}
                          onChange={(e) =>
                            updates.queue({
                              heatHalfLifeMs: e.currentTarget.valueAsNumber,
                            })
                          }
                        />
                        <output>
                          {config?.heatHalfLifeMs ??
                            SCREEN_LIMITS.heatHalfLifeMs.default}{' '}
                          ms
                        </output>
                      </FieldBody>
                    </Field>
                    <Field>
                      <span>{t('WPM window')}</span>
                      <FieldBody>
                        <Range
                          min={SCREEN_LIMITS.wpmWindowS.min}
                          max={SCREEN_LIMITS.wpmWindowS.max}
                          step={SCREEN_LIMITS.wpmWindowS.step}
                          value={
                            config?.wpmWindowS ??
                            SCREEN_LIMITS.wpmWindowS.default
                          }
                          disabled={!config}
                          onChange={(e) =>
                            updates.queue({
                              wpmWindowS: e.currentTarget.valueAsNumber,
                            })
                          }
                        />
                        <output>
                          {config?.wpmWindowS ??
                            SCREEN_LIMITS.wpmWindowS.default}{' '}
                          s
                        </output>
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
            )}
            renderDisabled={(page, state) => (
              <DisabledRow
                {...state.dragProps}
                $draggable={canManage}
                $dragging={state.dragging}
              >
                <SplitDragHandle title={t('Drag to enable')}>⋮⋮</SplitDragHandle>
                <PageTitle>{t(pageLabel(page))}</PageTitle>
              </DisabledRow>
            )}
          />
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
