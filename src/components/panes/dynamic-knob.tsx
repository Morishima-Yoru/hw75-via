import {useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useAppSelector} from 'src/store/hooks';
import {getBasicKeyToByte} from 'src/store/definitionsSlice';
import {useDynamicResource, useResourceWrite} from 'src/utils/dynamic-resource';
import {
  applyKnobPrefPatch,
  knobModeOptions,
  mergeKnobPref,
  packKnobLayout,
  splitKnobPrefs,
} from 'src/utils/knob-domain';
import {
  formatKnobKeycode,
  isKeybindKeycode,
} from 'src/utils/knob-keycode-format';
import {
  type DynamicDriver,
  type KnobConfig,
  type KnobPref,
  type KnobPrefUpdate,
} from 'src/utils/zmkx';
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
  signal: AbortSignal;
};

export function DynamicKnobTab({driver, signal}: ParentProps) {
  const {t} = useTranslation();
  const {basicKeyToByte, byteToKey} = useAppSelector(getBasicKeyToByte);
  const hasPrefs = driver.supports('knobPrefs');
  const hasLayout = driver.supports('knobLayout');
  const resource = useDynamicResource<KnobConfig>({
    signal,
    deps: [driver, signal],
    load: () => driver.knob.getConfig(),
    loadError: 'Cannot read knob configuration.',
  });
  const [layoutBusy, setLayoutBusy] = useState(false);
  const [selectedId, setSelectedId] = useState(0);
  const [keyPicker, setKeyPicker] = useState<{
    layerId: number;
    field: 'keyUp' | 'keyDown';
  } | null>(null);
  const [keyPickerError, setKeyPickerError] = useState('');
  const layoutBusyRef = useRef(false);

  function mergePref(config: KnobConfig | undefined, updated: KnobPref) {
    if (!config) return config;
    return {
      ...config,
      prefs: config.prefs.map((pref) =>
        pref.layerId === updated.layerId ? mergeKnobPref(pref, updated) : pref,
      ),
    };
  }

  function applyLocalPref(
    config: KnobConfig | undefined,
    patch: KnobPrefUpdate,
  ) {
    if (!config) return config;
    return {
      ...config,
      prefs: config.prefs.map((pref) =>
        pref.layerId === patch.layerId ? applyKnobPrefPatch(pref, patch) : pref,
      ),
    };
  }

  const prefWrites = useResourceWrite<KnobConfig, KnobPrefUpdate, KnobPref>(
    resource,
    {
      send: (patch) => driver.knob.updatePref(patch),
      shouldFlushBefore: (pending, next) => pending.layerId !== next.layerId,
      optimistic: applyLocalPref,
      confirmed: mergePref,
      errorMessage: 'Cannot update knob preferences.',
    },
  );
  const {value: config, loading, error} = resource;

  async function applyLayout(
    nextEnabled: KnobPref[],
    nextDisabled: KnobPref[],
  ) {
    if (!hasLayout || layoutBusyRef.current) return;
    prefWrites.flush();
    layoutBusyRef.current = true;
    setLayoutBusy(true);
    resource.clearError();
    try {
      await resource.run(
        () =>
          driver.knob.setLayout(packKnobLayout(nextEnabled, nextDisabled)),
        {errorMessage: 'Cannot update knob layout.'},
      );
    } finally {
      layoutBusyRef.current = false;
      if (resource.isActive()) setLayoutBusy(false);
    }
  }

  function formatKeycode(code?: number) {
    return formatKnobKeycode(code, basicKeyToByte, byteToKey, t('Unassigned'));
  }

  function closeKeyPicker() {
    setKeyPicker(null);
    setKeyPickerError('');
  }

  function selectKeycode(code: number) {
    if (!keyPicker) return;
    if (!isKeybindKeycode(code)) {
      setKeyPickerError('Unsupported keycode for knob keybind.');
      return;
    }
    const patch: KnobPrefUpdate = {layerId: keyPicker.layerId, active: true};
    patch[keyPicker.field] = code;
    prefWrites.queue(patch, true);
    closeKeyPicker();
  }

  if (!config) {
    return (
      <Panel>
        <h2>{t('Knob')}</h2>
        {loading ? (
          <StatusMessage role="status">
            {t('Loading knob settings…')}
          </StatusMessage>
        ) : (
          <ErrorMessage role="alert">{t(error)}</ErrorMessage>
        )}
      </Panel>
    );
  }

  const selectedPref =
    config.prefs.find((pref) => pref.layerId === selectedId) ?? config.prefs[0];
  const selectedLayer = selectedPref?.layerId ?? 0;
  const prefModes = knobModeOptions((feature) => driver.supports(feature));
  const {enabled: enabledPrefs, disabled: disabledPrefs} = splitKnobPrefs(
    config.prefs,
  );
  const canDrag = hasLayout && !layoutBusy;
  const keyPickerPref = keyPicker
    ? config.prefs.find((pref) => pref.layerId === keyPicker.layerId)
    : undefined;
  const renderFunctionName = (pref: KnobPref) => {
    const layerName = pref.layerName?.trim();
    if (layerName) return layerName;
    return pref.layerId === 0
      ? t('Keybind')
      : `${t('Keybind')} ${pref.layerId + 1}`;
  };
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
      name={renderFunctionName(pref)}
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
                  onPickKey={(field) => {
                    setKeyPickerError('');
                    setKeyPicker({layerId: selectedPref.layerId, field});
                  }}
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
      {error && <ErrorMessage role="alert">{t(error)}</ErrorMessage>}
      {keyPicker && (
        <KeycodePickerModal
          target={keyPicker}
          selectedKeycode={keyPickerPref?.[keyPicker.field]}
          error={keyPickerError}
          onSelect={selectKeycode}
          onClose={closeKeyPicker}
        />
      )}
    </div>
  );
}
