import {useTranslation} from 'react-i18next';
import {dynamicCapabilities} from 'src/utils/dynamic-capabilities';
import {useDynamicOperation} from 'src/utils/dynamic-resource';
import {
  useScreenConfig,
  type DynamicResourceHost,
} from 'src/utils/dynamic-resource-host';
import {resourceView} from 'src/utils/resource-view';
import {
  MIN_ENABLED_SCREEN_PAGES,
  PAGE_VU,
  isScreenPageLayoutValid,
  packScreenPages,
  screenPageLabel,
} from 'src/utils/screen-pages';
import {screenView} from 'src/utils/screen-view';
import {findVuStyle, VU_STYLES} from 'src/utils/vu-styles';
import type {DynamicDriver, ScreenPage} from 'src/utils/zmkx';
import {SCREEN_LIMITS} from 'src/utils/zmkx-protocol';
import {AccentRange} from '../inputs/accent-range';
import {AccentSelect} from '../inputs/accent-select';
import {
  DynamicResourcePhase,
  Field,
  Grip,
  GroupHeading,
  HintText,
  ItemName,
  ItemRow,
} from './dynamic-fields-ui';
import {SplitList, type SplitListItemState} from './dynamic-split-list';
import {ErrorMessage} from './dynamic-ui';

type Props = {
  driver: DynamicDriver;
  host: DynamicResourceHost;
};

export function DynamicScreenFields({driver, host}: Props) {
  const {t} = useTranslation();
  const caps = dynamicCapabilities(driver);
  const {resource, updates} = useScreenConfig(host);
  const styleOperation = useDynamicOperation(resource, {
    queue: updates,
    errorMessage: 'Cannot apply VU style.',
  });
  const layoutOperation = useDynamicOperation(resource, {
    queue: updates,
    errorMessage: 'Cannot update screen pages.',
    clearError: true,
  });
  const view = resourceView(resource);

  if (view.phase !== 'ready') {
    return (
      <DynamicResourcePhase
        heading="Pages"
        loadingLabel="Loading screen settings…"
        view={view}
      />
    );
  }

  const config = view.value;
  const hasPages = caps.screenPages;
  const canManage = hasPages && !layoutOperation.busy;
  const supportsVuStyle = caps.screenVuStyle;
  const {
    enabledPages,
    disabledPages,
    currentPage,
    selectedStyle,
    heatHalfLifeMs,
    wpmWindowS,
  } = screenView(config);

  async function applyVuStyle(id: number) {
    const next = findVuStyle(id);
    if (!next) return;
    await styleOperation.run(
      () => driver.screen.setVuStyle(next.id, next.program),
      {
        apply: (value) => (value ? {...value, vuStyleId: next.id} : value),
      },
    );
  }

  async function applyLayout(
    nextEnabled: ScreenPage[],
    nextDisabled: ScreenPage[],
  ) {
    if (!hasPages) return;
    if (!isScreenPageLayoutValid(nextEnabled)) return;
    await layoutOperation.run(() =>
      driver.screen.setConfig(packScreenPages(nextEnabled, nextDisabled)),
    );
  }

  const styleOptions = VU_STYLES.map((style) => ({
    value: style.id,
    label: t(style.name),
  }));

  function renderPage(
    page: ScreenPage,
    item: SplitListItemState,
    isEnabled: boolean,
  ) {
    const showing = isEnabled && currentPage === page;
    return (
      <ItemRow
        {...item.dragProps}
        $selected={showing}
        $dragging={item.dragging}
        $dropEdge={item.dropEdge}
        $muted={!isEnabled}
        onClick={() => {
          if (isEnabled) updates.queue({page}, true);
        }}
      >
        <Grip aria-hidden="true">⋮⋮</Grip>
        <ItemName>{t(screenPageLabel(page))}</ItemName>
      </ItemRow>
    );
  }

  return (
    <>
      <GroupHeading>{t('Pages')}</GroupHeading>
      <SplitList
        enabled={enabledPages}
        disabled={disabledPages}
        getId={(page) => page}
        canDrag={canManage}
        showDisabled={hasPages}
        minEnabled={MIN_ENABLED_SCREEN_PAGES}
        labels={{
          enabled: t('Enabled'),
          disabled: t('Hidden'),
          emptyEnabled: t('At least one page is required'),
          emptyDisabled: t('All pages enabled'),
        }}
        onCommit={(nextEnabled, nextDisabled) => {
          void applyLayout(nextEnabled, nextDisabled);
        }}
        renderEnabled={(page, state) => renderPage(page, state, true)}
        renderDisabled={(page, state) => renderPage(page, state, false)}
      />
      <HintText>{t('Drag to reorder · click to preview.')}</HintText>
      {currentPage === PAGE_VU && (
        <div>
          <GroupHeading>{t('VU Meter')}</GroupHeading>
          {supportsVuStyle && (
            <Field label={t('VU Style')}>
              <AccentSelect
                isDisabled={styleOperation.busy}
                options={styleOptions}
                value={
                  styleOptions.find(
                    (option) => option.value === selectedStyle.id,
                  ) ?? null
                }
                onChange={(option: any) => {
                  if (option) void applyVuStyle(Number(option.value));
                }}
              />
            </Field>
          )}
          <Field label={t('Heat Half-Life (ms)')}>
            <AccentRange
              min={SCREEN_LIMITS.heatHalfLifeMs.min}
              max={SCREEN_LIMITS.heatHalfLifeMs.max}
              step={SCREEN_LIMITS.heatHalfLifeMs.step}
              value={heatHalfLifeMs}
              onChange={(heatHalfLifeMs) =>
                updates.queue({heatHalfLifeMs})
              }
            />
          </Field>
          <Field label={t('WPM Window (s)')}>
            <AccentRange
              min={SCREEN_LIMITS.wpmWindowS.min}
              max={SCREEN_LIMITS.wpmWindowS.max}
              step={SCREEN_LIMITS.wpmWindowS.step}
              value={wpmWindowS}
              onChange={(wpmWindowS) => updates.queue({wpmWindowS})}
            />
          </Field>
          {styleOperation.busy && (
            <HintText>{t('Applying VU style…')}</HintText>
          )}
        </div>
      )}
      {view.error && <ErrorMessage role="alert">{t(view.error)}</ErrorMessage>}
    </>
  );
}
