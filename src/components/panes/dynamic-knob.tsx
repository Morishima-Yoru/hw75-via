import {useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useAppSelector} from 'src/store/hooks';
import {getBasicKeyToByte} from 'src/store/definitionsSlice';
import {formatKnobKeycode} from 'src/utils/knob-keycode-format';
import {isKeybindKeycode} from 'src/utils/keybind-keycode';
import {useWriteQueue} from 'src/utils/write-queue';
import {
  type DynamicDriver,
  type KnobConfig,
  type KnobPref,
  type KnobPrefUpdate,
} from 'src/utils/zmkx';
import {
  KnobFunctionRow,
  KnobPrefsEditor,
  knobModeOptions,
} from './dynamic-knob-editor';
import {KeycodePickerModal} from './dynamic-knob-picker';
import {SplitList} from './dynamic-split-list';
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

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.name === 'Error'
    ? error.message
    : fallback;
}

export function DynamicKnobTab({driver, signal}: ParentProps) {
  const {t} = useTranslation();
  const {basicKeyToByte, byteToKey} = useAppSelector(getBasicKeyToByte);
  const hasPrefs = driver.supports('knobPrefs');
  const hasLayout = driver.supports('knobLayout');
  const [config, setConfig] = useState<KnobConfig>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [layoutBusy, setLayoutBusy] = useState(false);
  const [selectedId, setSelectedId] = useState(0);
  const [keyPicker, setKeyPicker] = useState<{
    layerId: number;
    field: 'keyUp' | 'keyDown';
  } | null>(null);
  const [keyPickerError, setKeyPickerError] = useState('');
  const alive = useRef(true);
  const layoutBusyRef = useRef(false);

  function mergePref(updated: KnobPref) {
    setConfig((previous) => {
      if (!previous) return previous;
      return {
        ...previous,
        prefs: previous.prefs.map((pref) => {
          if (pref.layerId !== updated.layerId) return pref;
          const layerName = updated.layerName ?? pref.layerName;
          const icon = updated.icon ?? pref.icon;
          return {
            ...pref,
            ...updated,
            ...(layerName !== undefined ? {layerName} : {}),
            ...(icon !== undefined ? {icon} : {}),
          };
        }),
      };
    });
  }

  function applyLocalPref(patch: KnobPrefUpdate) {
    setConfig((previous) => {
      if (!previous) return previous;
      return {
        ...previous,
        prefs: previous.prefs.map((pref) =>
          pref.layerId === patch.layerId
            ? {
                ...pref,
                active: patch.active,
                ...(patch.layerName !== undefined
                  ? {layerName: patch.layerName}
                  : {}),
                ...(patch.mode !== undefined ? {mode: patch.mode} : {}),
                ...(patch.ppr !== undefined ? {ppr: patch.ppr} : {}),
                ...(patch.torqueLimit !== undefined
                  ? {torqueLimit: patch.torqueLimit}
                  : {}),
                ...(patch.keyUp !== undefined ? {keyUp: patch.keyUp} : {}),
                ...(patch.keyDown !== undefined
                  ? {keyDown: patch.keyDown}
                  : {}),
                ...(patch.icon !== undefined ? {icon: patch.icon} : {}),
              }
            : pref,
        ),
      };
    });
  }

  const prefWrites = useWriteQueue<KnobPrefUpdate, KnobPref>({
    send: (patch) => driver.knob.updatePref(patch),
    merge: (pending, next) => (pending ? {...pending, ...next} : next),
    flushBefore: (pending, next) => pending.layerId !== next.layerId,
    isActive: () => alive.current && !signal.aborted,
    onQueue: (patch) => applyLocalPref(patch),
    onSuccess: (updated) => mergePref(updated),
    onError: (err) => {
      setError(errorMessage(err, 'Cannot update knob preferences.'));
    },
  });

  async function applyLayout(
    nextEnabled: KnobPref[],
    nextDisabled: KnobPref[],
  ) {
    if (!hasLayout || layoutBusyRef.current) return;
    prefWrites.flush();
    layoutBusyRef.current = true;
    setLayoutBusy(true);
    setError('');
    try {
      const ordered = [...nextEnabled, ...nextDisabled];
      const updated = await driver.knob.setLayout({
        order: ordered.map((pref) => pref.layerId),
        disabled: nextDisabled.map((pref) => pref.layerId),
      });
      if (alive.current && !signal.aborted) setConfig(updated);
    } catch (err) {
      if (alive.current && !signal.aborted) {
        setError(errorMessage(err, 'Cannot update knob layout.'));
      }
    } finally {
      layoutBusyRef.current = false;
      if (alive.current && !signal.aborted) setLayoutBusy(false);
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

  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    setLoading(true);
    setError('');
    driver.knob
      .getConfig()
      .then(
        (next) => {
          if (!cancelled) setConfig(next);
        },
        (err) => {
          if (!cancelled && !signal.aborted) {
            setError(errorMessage(err, 'Cannot read knob configuration.'));
          }
        },
      )
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      alive.current = false;
      prefWrites.invalidate();
    };
  }, [driver, signal]);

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
  const prefModes = knobModeOptions(
    driver.supports('knobSpringReport'),
    driver.supports('knobProfileSwitch'),
  );
  const enabledPrefs = config.prefs.filter((pref) => !pref.disabled);
  const disabledPrefs = config.prefs.filter((pref) => pref.disabled);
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
                    renderEnabled={(pref, state) => (
                      <KnobFunctionRow
                        pref={pref}
                        name={renderFunctionName(pref)}
                        selected={selectedLayer === pref.layerId}
                        draggable={canDrag}
                        dragging={state.dragging}
                        dropEdge={state.dropEdge}
                        dragProps={state.dragProps}
                        showDragHandle={hasLayout}
                        onSelect={() => selectPref(pref)}
                      />
                    )}
                    renderDisabled={(pref, state) => (
                      <KnobFunctionRow
                        pref={pref}
                        name={renderFunctionName(pref)}
                        selected={selectedLayer === pref.layerId}
                        draggable={canDrag}
                        disabled
                        dragging={state.dragging}
                        dragProps={state.dragProps}
                        showDragHandle={hasLayout}
                        onSelect={() => selectPref(pref)}
                      />
                    )}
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
