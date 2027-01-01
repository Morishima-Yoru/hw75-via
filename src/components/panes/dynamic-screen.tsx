import {useEffect} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import {useDynamicOperation} from 'src/utils/dynamic-resource';
import {
  useScreenConfig,
  type DynamicResourceHost,
} from 'src/utils/dynamic-resource-host';
import type {DynamicDriver, ScreenPage} from 'src/utils/zmkx';
import {
  MIN_ENABLED_SCREEN_PAGES,
  PAGE_VU,
  isScreenPageLayoutValid,
  packScreenPages,
  resolveCurrentPage,
  screenPageHint,
  screenPageLabel,
  splitScreenPages,
} from 'src/utils/screen-pages';
import {SCREEN_LIMITS} from 'src/utils/zmkx-protocol';
import {findVuStyle, VU_STYLES} from 'src/utils/vu-styles';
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
  host: DynamicResourceHost;
};

const SCREEN_SYNC_INTERVAL_MS = 2500;

export function DynamicScreenTab({driver, host}: Props) {
  const {t} = useTranslation();
  const {resource, updates} = useScreenConfig(host);
  const styleOperation = useDynamicOperation(resource, {
    errorMessage: 'Cannot apply VU style.',
  });
  const layoutOperation = useDynamicOperation(resource, {
    queue: updates,
    errorMessage: 'Cannot update screen pages.',
    clearError: true,
  });
  const syncOperation = useDynamicOperation(resource, {
    queue: updates,
    errorMessage: 'Cannot refresh screen settings.',
    errorSink: 'operation',
  });
  const {value: config, loading, error} = resource;

  useEffect(() => {
    const sync = () => {
      if (document.visibilityState !== 'visible' || resource.loading) return;
      if (layoutOperation.busy || styleOperation.busy) return;
      void syncOperation.run(() => driver.screen.getConfig());
    };

    sync();
    const timer = setInterval(sync, SCREEN_SYNC_INTERVAL_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') sync();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [driver, resource, syncOperation, layoutOperation, styleOperation]);

  async function applyVuStyle(id: number) {
    const next = VU_STYLES.find((style) => style.id === id);
    if (!next) return;
    await styleOperation.run(
      () => driver.screen.setVuStyle(next.id, next.program),
      {
        apply: (value) => (value ? {...value, vuStyleId: next.id} : value),
      },
    );
  }

  const hasPages = driver.supports('screenPages');
  const canManage = hasPages && Boolean(config) && !layoutOperation.busy;

  async function applyLayout(
    nextEnabled: ScreenPage[],
    nextDisabled: ScreenPage[],
  ) {
    if (!hasPages || !config) return;
    if (!isScreenPageLayoutValid(nextEnabled)) return;
    await layoutOperation.run(() =>
      driver.screen.setConfig(packScreenPages(nextEnabled, nextDisabled)),
    );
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
  const {enabled: enabledPages, disabled: disabledPages} = splitScreenPages(
    config?.pageOrder,
    config?.pageDisabled,
  );
  const currentPage = resolveCurrentPage(config?.page, enabledPages);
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
                {t(screenPageLabel(page))}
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
            minEnabled={MIN_ENABLED_SCREEN_PAGES}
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
                  <PageTitle>{t(screenPageLabel(page))}</PageTitle>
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
                              disabled={!config || styleOperation.busy}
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
                        {styleOperation.busy && (
                          <StatusMessage role="status">
                            {t('Applying VU style…')}
                          </StatusMessage>
                        )}
                      </>
                    )}
                  </PageProps>
                ) : (
                  screenPageHint(page) && <Hint>{t(screenPageHint(page))}</Hint>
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
                <PageTitle>{t(screenPageLabel(page))}</PageTitle>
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
