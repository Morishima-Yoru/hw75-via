import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useAppSelector} from 'src/store/hooks';
import {getBasicKeyToByte} from 'src/store/definitionsSlice';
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
import {
  formatKnobKeycode,
  knobKeybindPatch,
} from 'src/utils/knob-keycode-format';
import {knobLayerDisplayName} from 'src/utils/knob-naming';
import {resourceView} from 'src/utils/resource-view';
import type {DynamicDriver, KnobPref} from 'src/utils/zmkx';
import {KnobFunctionRow, KnobPrefsEditor} from './dynamic-knob-editor';
import {KeycodePickerModal} from './dynamic-knob-picker';
import {SplitList, type SplitListItemState} from './dynamic-split-list';
import {
  ErrorMessage,
  Field,
  FieldBody,
  Hint,
  Notice,
  Panel,
  StatusMessage,
} from './dynamic-ui';

type ParentProps = {
  driver: DynamicDriver;
  host: DynamicResourceHost;
};

export function DynamicKnobTab({driver, host}: ParentProps) {
  const {t} = useTranslation();
  const {basicKeyToByte, byteToKey} = useAppSelector(getBasicKeyToByte);
  const hasPrefs = driver.supports('knobPrefs');
  const hasLayout = driver.supports('knobLayout');
  const {resource, prefUpdates: prefWrites} = useKnobConfig(host);
  const layoutOperation = useDynamicOperation(resource, {
    queue: prefWrites,
    errorMessage: 'Cannot update knob layout.',
  });
  const [selectedId, setSelectedId] = useState(0);
  const [keyPicker, setKeyPicker] = useState<{
    layerId: number;
    field: 'keyUp' | 'keyDown';
  } | null>(null);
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

  function selectKeycode(code: number) {
    if (!keyPicker) return;
    const result = knobKeybindPatch(
      keyPickerPref ?? keyPicker.layerId,
      keyPicker.field,
      code,
    );
    // KeycodeChooser filters with isKeybindKeycode; rejection is defensive.
    if (!result.ok) return;
    prefWrites.queue(result.patch, result.immediate);
    closeKeyPicker();
  }

  if (view.phase !== 'ready') {
    return (
      <Panel>
        <h2>{t('Knob')}</h2>
        {view.phase === 'loading' && (
          <StatusMessage role="status">
            {t('Loading knob settings…')}
          </StatusMessage>
        )}
        {view.phase === 'failed' && (
          <ErrorMessage role="alert">{t(view.error)}</ErrorMessage>
        )}
        {view.phase === 'unavailable' && (
          <Notice>{t('No knob layer preferences available.')}</Notice>
        )}
      </Panel>
    );
  }

  const config = view.value;
  const selectedPref =
    config.prefs.find((pref) => pref.layerId === selectedId) ?? config.prefs[0];
  const selectedLayer = selectedPref?.layerId ?? 0;
  const prefModes = knobModeOptions((feature) => driver.supports(feature));
  const {enabled: enabledPrefs, disabled: disabledPrefs} = splitKnobPrefs(
    config.prefs,
  );
  const canDrag = hasLayout && !layoutOperation.busy;
  const keyPickerPref = keyPicker
    ? config.prefs.find((pref) => pref.layerId === keyPicker.layerId)
    : undefined;
  const selectPref = (pref: KnobPref) => {
    prefWrites.flush();
    setSelectedId(pref.layerId);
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
      draggable={canDrag}
      disabled={disabled}
      dragging={state.dragging}
      dropEdge={state.dropEdge}
      dragProps={state.dragProps}
      showDragHandle={hasLayout}
      onSelect={() => selectPref(pref)}
    />
  );

  return (
    <div style={{display: 'grid', gap: '16px'}}>
      {hasPrefs ? (
        <Panel>
          <h2>{t('Preferences')}</h2>
          {config.demo && (
            <Notice>
              {t('Please disable test mode before making settings.')}
            </Notice>
          )}
          {!config.demo && (
            <>
              <Field as="div">
                <span>{t('Knob functions')}</span>
                <FieldBody>
                  <SplitList
                    enabled={enabledPrefs}
                    disabled={disabledPrefs}
                    getId={(pref) => pref.layerId}
                    canDrag={canDrag}
                    labels={{
                      enabled: t('Enabled functions'),
                      disabled: t('Available functions'),
                      emptyEnabled: t('Drag a function here to enable it.'),
                      emptyDisabled: t('Drag a function here to disable it.'),
                    }}
                    onCommit={(nextEnabled, nextDisabled) => {
                      void applyLayout(nextEnabled, nextDisabled);
                    }}
                    renderEnabled={(pref, state) => renderPrefRow(pref, state)}
                    renderDisabled={(pref, state) =>
                      renderPrefRow(pref, state, true)
                    }
                  />
                  <Hint>
                    {t(
                      'Drag functions between the lists to enable or disable them. Drag within Enabled functions to change their order.',
                    )}
                  </Hint>
                </FieldBody>
              </Field>
              {selectedPref?.disabled && (
                <Notice>{t('This knob function is disabled.')}</Notice>
              )}
              {selectedPref ? (
                <KnobPrefsEditor
                  pref={selectedPref}
                  modes={prefModes}
                  disabled={Boolean(selectedPref.disabled)}
                  formatKeycode={formatKeycode}
                  onPickKey={(field) =>
                    setKeyPicker({layerId: selectedPref.layerId, field})
                  }
                  onQueue={prefWrites.queue}
                />
              ) : (
                <Notice>{t('No knob layer preferences available.')}</Notice>
              )}
            </>
          )}
        </Panel>
      ) : (
        <Panel>
          <h2>{t('Preferences')}</h2>
          <Notice>{t('No knob layer preferences available.')}</Notice>
        </Panel>
      )}
      {view.error && (
        <ErrorMessage role="alert">{t(view.error)}</ErrorMessage>
      )}
      {keyPicker && (
        <KeycodePickerModal
          target={keyPicker}
          selectedKeycode={keyPickerPref?.[keyPicker.field]}
          onSelect={selectKeycode}
          onClose={closeKeyPicker}
        />
      )}
    </div>
  );
}
