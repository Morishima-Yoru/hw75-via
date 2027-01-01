import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {getBasicKeyToByte} from 'src/store/definitionsSlice';
import {useAppSelector} from 'src/store/hooks';
import {dynamicCapabilities} from 'src/utils/dynamic-capabilities';
import {useDynamicOperation} from 'src/utils/dynamic-resource';
import {
  useKnobConfig,
  type DynamicResourceHost,
} from 'src/utils/dynamic-resource-host';
import {
  knobModeOptions,
  packKnobLayout,
  splitKnobPrefs,
} from 'src/utils/knob-domain';
import {formatKnobKeycode} from 'src/utils/knob-keycode-format';
import {knobLayerDisplayName} from 'src/utils/knob-naming';
import {
  commitKnobPicker,
  knobPickerKeycode,
  resolveKnobSelection,
  type KnobPickerTarget,
} from 'src/utils/knob-picker';
import {resourceView} from 'src/utils/resource-view';
import type {DynamicDriver, KnobPref} from 'src/utils/zmkx';
import {KnobFunctionRow, KnobPrefsEditor} from './dynamic-knob-editor';
import {KeycodePickerModal} from './dynamic-knob-picker';
import {
  DynamicResourcePhase,
  GroupHeading,
  HintText,
} from './dynamic-fields-ui';
import {SplitList, type SplitListItemState} from './dynamic-split-list';
import {ErrorMessage, Notice} from './dynamic-ui';

type Props = {
  driver: DynamicDriver;
  host: DynamicResourceHost;
  selectedLayerId: number;
  onSelectLayer: (layerId: number) => void;
};

export function DynamicKnobFields({
  driver,
  host,
  selectedLayerId,
  onSelectLayer,
}: Props) {
  const {t} = useTranslation();
  const {basicKeyToByte, byteToKey} = useAppSelector(getBasicKeyToByte);
  const caps = dynamicCapabilities(driver);
  const hasPrefs = caps.knobPrefs;
  const hasLayout = caps.knobLayout;
  const {resource, prefUpdates: prefWrites} = useKnobConfig(host);
  const layoutOperation = useDynamicOperation(resource, {
    queue: prefWrites,
    errorMessage: 'Cannot update knob layout.',
  });
  const [keyPicker, setKeyPicker] = useState<KnobPickerTarget | null>(null);
  const view = resourceView(resource);

  async function applyLayout(
    nextEnabled: KnobPref[],
    nextDisabled: KnobPref[],
  ) {
    if (!hasLayout || layoutOperation.busy) return;
    await layoutOperation.run(() =>
      driver.knob.setLayout(packKnobLayout(nextEnabled, nextDisabled)),
    );
  }

  function formatKeycode(code?: number) {
    return formatKnobKeycode(code, basicKeyToByte, byteToKey, t('Unassigned'));
  }

  function closeKeyPicker() {
    setKeyPicker(null);
  }

  if (view.phase !== 'ready') {
    return (
      <DynamicResourcePhase
        heading="Functions"
        loadingLabel="Loading knob settings…"
        view={view}
        unavailable={
          <HintText>{t('No knob layer preferences available.')}</HintText>
        }
      />
    );
  }

  const config = view.value;
  const selectedPref = resolveKnobSelection(config.prefs, selectedLayerId);
  const selectedLayer = selectedPref?.layerId ?? 0;
  const prefModes = knobModeOptions((feature) => caps[feature]);
  const {enabled: enabledPrefs, disabled: disabledPrefs} = splitKnobPrefs(
    config.prefs,
  );
  const canDrag = hasLayout && !layoutOperation.busy;
  const selectKeycode = (code: number) => {
    if (!keyPicker) return;
    const result = commitKnobPicker(config.prefs, keyPicker, code);
    if (!result.ok) {
      if (result.reason === 'missingLayer') closeKeyPicker();
      return;
    }
    prefWrites.queue(result.patch, result.immediate);
    closeKeyPicker();
  };
  const selectPref = (pref: KnobPref) => {
    prefWrites.flush();
    onSelectLayer(pref.layerId);
  };
  const renderPrefRow = (
    pref: KnobPref,
    state: SplitListItemState,
    disabled = false,
  ) => (
    <KnobFunctionRow
      pref={pref}
      name={knobLayerDisplayName(pref, {keybind: t('Keybind')})}
      selected={selectedLayer === pref.layerId}
      disabled={disabled}
      draggable={canDrag}
      dragging={state.dragging}
      dropEdge={state.dropEdge}
      dragProps={state.dragProps}
      showDragHandle={hasLayout}
      onSelect={() => selectPref(pref)}
    />
  );

  return (
    <>
      {hasPrefs ? (
        <>
          <GroupHeading>{t('Functions')}</GroupHeading>
          {config.demo ? (
            <Notice>
              {t('Please disable test mode before making settings.')}
            </Notice>
          ) : (
            <>
              <SplitList
                enabled={enabledPrefs}
                disabled={disabledPrefs}
                getId={(pref) => pref.layerId}
                canDrag={canDrag}
                labels={{
                  enabled: t('Active'),
                  disabled: t('Available'),
                  emptyEnabled: t('Drag a function here'),
                  emptyDisabled: t('All functions active'),
                }}
                onCommit={(nextEnabled, nextDisabled) => {
                  void applyLayout(nextEnabled, nextDisabled);
                }}
                renderEnabled={(pref, state) => renderPrefRow(pref, state)}
                renderDisabled={(pref, state) =>
                  renderPrefRow(pref, state, true)
                }
              />
              <HintText>{t('Drag to move · click to select.')}</HintText>
              <GroupHeading>
                {selectedPref
                  ? `${t('Selected')} · ${knobLayerDisplayName(selectedPref, {
                      keybind: t('Keybind'),
                    })}`
                  : t('Selected')}
              </GroupHeading>
              {selectedPref ? (
                <KnobPrefsEditor
                  pref={selectedPref}
                  modes={prefModes}
                  formatKeycode={formatKeycode}
                  onPickKey={(field) =>
                    setKeyPicker({layerId: selectedPref.layerId, field})
                  }
                  onQueue={prefWrites.queue}
                />
              ) : (
                <HintText>
                  {t('Select a function above to edit it.')}
                </HintText>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <GroupHeading>{t('Functions')}</GroupHeading>
          <HintText>{t('No knob layer preferences available.')}</HintText>
        </>
      )}
      {view.error && <ErrorMessage role="alert">{t(view.error)}</ErrorMessage>}
      {keyPicker && (
        <KeycodePickerModal
          target={keyPicker}
          selectedKeycode={knobPickerKeycode(config.prefs, keyPicker)}
          onSelect={selectKeycode}
          onClose={closeKeyPicker}
        />
      )}
    </>
  );
}
