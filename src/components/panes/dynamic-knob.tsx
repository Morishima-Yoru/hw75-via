import {DragEvent, useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import {useAppSelector} from 'src/store/hooks';
import {getBasicKeyToByte} from 'src/store/definitionsSlice';
import {anyKeycodeToString} from 'src/utils/advanced-keys';
import {isKeybindKeycode} from 'src/utils/keybind-keycode';
import {
  KNOB_FUNCTION_KINDS,
  type DynamicDriver,
  type KnobConfig,
  type KnobMode,
  type KnobPref,
  type KnobPrefUpdate,
} from 'src/utils/zmkx';
import {KeycodePane} from './configure-panes/keycode';
import {
  Checkbox,
  ErrorMessage,
  Field,
  FieldBody,
  Hint,
  Notice,
  Panel,
  Range,
  Segmented,
  SmallButton,
  StatusMessage,
} from './dynamic-ui';

const MODE_DISABLE = 0;
const MODE_INERTIA = 1;
const MODE_ENCODER = 2;
const MODE_SPRING = 3;
const MODE_SWITCH = 7;
const FUNCTION_KEYBIND = KNOB_FUNCTION_KINDS[1];

const PREF_MODES: readonly {value: KnobMode; label: string}[] = [
  {value: MODE_DISABLE, label: 'Disable'},
  {value: MODE_INERTIA, label: 'Inertia'},
  {value: MODE_ENCODER, label: 'Encoder'},
  {value: MODE_SPRING, label: 'Spring'},
  {value: MODE_SWITCH, label: 'Switch'},
];

const FunctionBoard = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  width: 100%;

  @media (max-width: 680px) {
    grid-template-columns: 1fr;
  }
`;

const FunctionColumn = styled.div<{$dropOver?: boolean; $muted?: boolean}>`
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

const FunctionMain = styled.div`
  display: flex;
  gap: 8px;
  align-items: center;
  min-width: 0;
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

const FunctionRow = styled.div<{
  $selected: boolean;
  $disabled: boolean;
  $draggable?: boolean;
  $dragging?: boolean;
  $dropEdge?: 'before' | 'after';
}>`
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  padding: 8px 10px;
  border: 1px solid
    ${({$selected}) =>
      $selected ? 'var(--color_accent)' : 'var(--border_color_cell)'};
  border-radius: 6px;
  background: ${({$selected}) =>
    $selected ? 'var(--bg_outside-accent)' : 'transparent'};
  opacity: ${({$disabled, $dragging}) =>
    $dragging ? 0.45 : $disabled ? 0.72 : 1};
  cursor: ${({$draggable}) => ($draggable ? 'grab' : 'default')};
  box-shadow: ${({$dropEdge}) =>
    $dropEdge === 'before'
      ? 'inset 0 2px 0 var(--color_accent)'
      : $dropEdge === 'after'
        ? 'inset 0 -2px 0 var(--color_accent)'
        : 'none'};
`;

const KeyPickerOverlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgb(0 0 0 / 55%);
`;

const KeyPickerDialog = styled.div`
  display: flex;
  flex-direction: column;
  width: min(1000px, 100%);
  height: min(720px, 88vh);
  overflow: hidden;
  border: 1px solid var(--border_color_cell);
  border-radius: 8px;
  background: var(--bg_control);
  color: var(--color_label-highlighted);
`;

const KeyPickerHeader = styled.div`
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border_color_cell);
`;

const KeyPickerBody = styled.div`
  display: grid;
  flex: 1;
  grid-template-columns: min-content minmax(0, 1fr);
  min-height: 0;
  overflow: hidden;
`;

const KeyPickerNotice = styled.div`
  padding: 10px 16px;
  color: var(--color_error, #d15e5e);
  font-size: 14px;
`;

type ParentProps = {
  driver: DynamicDriver;
  signal: AbortSignal;
};

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.name === 'Error'
    ? error.message
    : fallback;
}

function radNorm(rad: number) {
  const full = Math.PI * 2;
  const normalized = rad % full;
  return normalized >= 0 ? normalized : normalized + full;
}

function radToDeg(rad: number) {
  return (360 * rad) / (Math.PI * 2);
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
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    list: 'enabled' | 'disabled';
    id?: number;
    after?: boolean;
  } | null>(null);
  const [keyPicker, setKeyPicker] = useState<{
    layerId: number;
    field: 'keyUp' | 'keyDown';
  } | null>(null);
  const [keyPickerError, setKeyPickerError] = useState('');
  const alive = useRef(true);
  const layoutBusyRef = useRef(false);
  const prefVersion = useRef(0);
  const pendingPref = useRef<KnobPrefUpdate>();
  const prefTimer = useRef<number>();

  function mergePref(updated: KnobPref) {
    setConfig((previous) => {
      if (!previous) return previous;
      return {
        ...previous,
        prefs: previous.prefs.map((pref) =>
          pref.layerId === updated.layerId
            ? {
                ...pref,
                ...updated,
                layerName: updated.layerName ?? pref.layerName,
              }
            : pref,
        ),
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
                ...(patch.mode !== undefined ? {mode: patch.mode} : {}),
                ...(patch.ppr !== undefined ? {ppr: patch.ppr} : {}),
                ...(patch.torqueLimit !== undefined
                  ? {torqueLimit: patch.torqueLimit}
                  : {}),
                ...(patch.keyUp !== undefined ? {keyUp: patch.keyUp} : {}),
                ...(patch.keyDown !== undefined
                  ? {keyDown: patch.keyDown}
                  : {}),
              }
            : pref,
        ),
      };
    });
  }

  function flushPref() {
    if (prefTimer.current !== undefined) {
      window.clearTimeout(prefTimer.current);
      prefTimer.current = undefined;
    }
    const patch = pendingPref.current;
    pendingPref.current = undefined;
    if (!patch || signal.aborted) return;
    const version = prefVersion.current;
    driver.knob.updatePref(patch).then(
      (updated) => {
        if (
          alive.current &&
          !signal.aborted &&
          version === prefVersion.current
        ) {
          mergePref(updated);
        }
      },
      (err) => {
        if (alive.current && !signal.aborted) {
          setError(errorMessage(err, 'Cannot update knob preferences.'));
        }
      },
    );
  }

  function queuePref(patch: KnobPrefUpdate, immediate = false) {
    if (pendingPref.current && pendingPref.current.layerId !== patch.layerId) {
      flushPref();
    }
    prefVersion.current++;
    applyLocalPref(patch);
    pendingPref.current = pendingPref.current
      ? {...pendingPref.current, ...patch}
      : patch;
    if (immediate) {
      flushPref();
    } else if (prefTimer.current === undefined) {
      prefTimer.current = window.setTimeout(flushPref, 100);
    }
  }

  async function applyLayout(
    nextEnabled: KnobPref[],
    nextDisabled: KnobPref[],
  ) {
    if (!hasLayout || layoutBusyRef.current) return;
    flushPref();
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

  function resetDrag() {
    setDraggingId(null);
    setDropTarget(null);
  }

  function dragStart(event: DragEvent<HTMLDivElement>, layerId: number) {
    if (!hasLayout || layoutBusyRef.current) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(layerId));
    setDraggingId(layerId);
  }

  function dropIntoEnabled(targetId: number | null, after: boolean) {
    if (
      !config ||
      draggingId === null ||
      layoutBusyRef.current ||
      targetId === draggingId
    ) {
      resetDrag();
      return;
    }
    const dragged = config.prefs.find((pref) => pref.layerId === draggingId);
    if (!dragged) {
      resetDrag();
      return;
    }
    const enabled = config.prefs.filter(
      (pref) => !pref.disabled && pref.layerId !== draggingId,
    );
    let index = enabled.length;
    if (targetId !== null) {
      const targetIndex = enabled.findIndex(
        (pref) => pref.layerId === targetId,
      );
      if (targetIndex >= 0) index = targetIndex + (after ? 1 : 0);
    }
    const nextEnabled = [...enabled];
    nextEnabled.splice(index, 0, {...dragged, disabled: false});
    const nextDisabled = config.prefs.filter(
      (pref) => pref.disabled && pref.layerId !== draggingId,
    );
    void applyLayout(nextEnabled, nextDisabled);
    resetDrag();
  }

  function dropIntoDisabled() {
    if (!config || draggingId === null || layoutBusyRef.current) {
      resetDrag();
      return;
    }
    const dragged = config.prefs.find((pref) => pref.layerId === draggingId);
    if (!dragged || dragged.disabled) {
      resetDrag();
      return;
    }
    const nextEnabled = config.prefs.filter(
      (pref) => !pref.disabled && pref.layerId !== draggingId,
    );
    const nextDisabled = [
      ...config.prefs.filter((pref) => pref.disabled),
      {...dragged, disabled: true},
    ];
    void applyLayout(nextEnabled, nextDisabled);
    resetDrag();
  }

  function formatKeycode(code?: number) {
    if (!code) return t('Unassigned');
    try {
      return (
        anyKeycodeToString(code, basicKeyToByte, byteToKey) ||
        `0x${code.toString(16).toUpperCase()}`
      );
    } catch {
      return `0x${code.toString(16).toUpperCase()}`;
    }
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
    queuePref(patch, true);
    closeKeyPicker();
  }

  useEffect(() => {
    if (!keyPicker) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeKeyPicker();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [keyPicker]);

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
      if (prefTimer.current !== undefined) {
        window.clearTimeout(prefTimer.current);
        prefTimer.current = undefined;
      }
      pendingPref.current = undefined;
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
  const showSpring = driver.supports('knobSpringReport');
  const showSwitch = driver.supports('knobProfileSwitch');
  const prefModes = PREF_MODES.filter(
    (mode) =>
      (mode.value !== MODE_SPRING || showSpring) &&
      (mode.value !== MODE_SWITCH || showSwitch),
  );
  const enabledPrefs = config.prefs.filter((pref) => !pref.disabled);
  const disabledPrefs = config.prefs.filter((pref) => pref.disabled);
  const keyPickerPref = keyPicker
    ? config.prefs.find((pref) => pref.layerId === keyPicker.layerId)
    : undefined;
  const renderFunctionName = (pref: KnobPref) =>
    pref.layerName ?? `Layer ${pref.layerId}`;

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
                  <FunctionBoard>
                    <FunctionColumn
                      $dropOver={
                        dropTarget?.list === 'enabled' &&
                        dropTarget.id === undefined
                      }
                      onDragOver={(event) => {
                        if (draggingId === null || layoutBusyRef.current)
                          return;
                        event.preventDefault();
                        setDropTarget({list: 'enabled'});
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        dropIntoEnabled(null, true);
                      }}
                    >
                      <ColumnTitle>{t('Enabled functions')}</ColumnTitle>
                      {enabledPrefs.map((pref) => {
                        const name = renderFunctionName(pref);
                        const dropEdge =
                          dropTarget?.list === 'enabled' &&
                          dropTarget.id === pref.layerId
                            ? dropTarget.after
                              ? 'after'
                              : 'before'
                            : undefined;
                        return (
                          <FunctionRow
                            key={pref.layerId}
                            draggable={hasLayout && !layoutBusy}
                            $draggable={hasLayout && !layoutBusy}
                            $selected={selectedLayer === pref.layerId}
                            $disabled={false}
                            $dragging={draggingId === pref.layerId}
                            $dropEdge={dropEdge}
                            onDragStart={(event) =>
                              dragStart(event, pref.layerId)
                            }
                            onDragEnd={resetDrag}
                            onDragOver={(event) => {
                              if (
                                draggingId === null ||
                                layoutBusyRef.current
                              ) {
                                return;
                              }
                              event.preventDefault();
                              event.stopPropagation();
                              const rect =
                                event.currentTarget.getBoundingClientRect();
                              const after =
                                event.clientY > rect.top + rect.height / 2;
                              setDropTarget({
                                list: 'enabled',
                                id: pref.layerId,
                                after,
                              });
                            }}
                            onDrop={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              const rect =
                                event.currentTarget.getBoundingClientRect();
                              const after =
                                event.clientY > rect.top + rect.height / 2;
                              dropIntoEnabled(pref.layerId, after);
                            }}
                          >
                            <FunctionMain>
                              {hasLayout && (
                                <DragHandle title={t('Drag to reorder')}>
                                  ⋮⋮
                                </DragHandle>
                              )}
                              <SmallButton
                                type="button"
                                $active={selectedLayer === pref.layerId}
                                aria-pressed={selectedLayer === pref.layerId}
                                onClick={() => {
                                  flushPref();
                                  setSelectedId(pref.layerId);
                                }}
                              >
                                {name}
                              </SmallButton>
                            </FunctionMain>
                          </FunctionRow>
                        );
                      })}
                      {!enabledPrefs.length && (
                        <EmptyHint>
                          {t('Drag a function here to enable it.')}
                        </EmptyHint>
                      )}
                    </FunctionColumn>
                    <FunctionColumn
                      $muted
                      $dropOver={dropTarget?.list === 'disabled'}
                      onDragOver={(event) => {
                        if (draggingId === null || layoutBusyRef.current)
                          return;
                        event.preventDefault();
                        setDropTarget({list: 'disabled'});
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        dropIntoDisabled();
                      }}
                    >
                      <ColumnTitle>{t('Available functions')}</ColumnTitle>
                      {disabledPrefs.map((pref) => {
                        const name = renderFunctionName(pref);
                        return (
                          <FunctionRow
                            key={pref.layerId}
                            draggable={hasLayout && !layoutBusy}
                            $draggable={hasLayout && !layoutBusy}
                            $selected={selectedLayer === pref.layerId}
                            $disabled
                            $dragging={draggingId === pref.layerId}
                            onDragStart={(event) =>
                              dragStart(event, pref.layerId)
                            }
                            onDragEnd={resetDrag}
                          >
                            <FunctionMain>
                              {hasLayout && (
                                <DragHandle title={t('Drag to reorder')}>
                                  ⋮⋮
                                </DragHandle>
                              )}
                              <SmallButton
                                type="button"
                                $active={selectedLayer === pref.layerId}
                                aria-pressed={selectedLayer === pref.layerId}
                                onClick={() => {
                                  flushPref();
                                  setSelectedId(pref.layerId);
                                }}
                              >
                                {name}
                              </SmallButton>
                            </FunctionMain>
                          </FunctionRow>
                        );
                      })}
                      {!disabledPrefs.length && (
                        <EmptyHint>
                          {t('Drag a function here to disable it.')}
                        </EmptyHint>
                      )}
                    </FunctionColumn>
                  </FunctionBoard>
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
                  onQueue={queuePref}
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
        <KeyPickerOverlay
          role="dialog"
          aria-modal="true"
          aria-label={t('Choose keycode')}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeKeyPicker();
          }}
        >
          <KeyPickerDialog>
            <KeyPickerHeader>
              <strong>
                {t('Choose keycode')} —{' '}
                {t(keyPicker.field === 'keyUp' ? 'Up key' : 'Down key')}
              </strong>
              <SmallButton type="button" onClick={closeKeyPicker}>
                {t('Close')}
              </SmallButton>
            </KeyPickerHeader>
            {keyPickerError && (
              <KeyPickerNotice role="alert">
                {t(keyPickerError)}
              </KeyPickerNotice>
            )}
            <KeyPickerBody>
              <KeycodePane
                key={`${keyPicker.layerId}-${keyPicker.field}`}
                selectedKeycode={keyPickerPref?.[keyPicker.field]}
                onSelectKeycode={selectKeycode}
                isKeycodeEnabled={isKeybindKeycode}
              />
            </KeyPickerBody>
          </KeyPickerDialog>
        </KeyPickerOverlay>
      )}
    </div>
  );
}

type PrefsEditorProps = {
  pref: KnobPref;
  modes: readonly {value: KnobMode; label: string}[];
  disabled?: boolean;
  formatKeycode: (code?: number) => string;
  onPickKey: (field: 'keyUp' | 'keyDown') => void;
  onQueue: (patch: KnobPrefUpdate, immediate?: boolean) => void;
};

function KnobPrefsEditor({
  pref,
  modes,
  disabled = false,
  formatKeycode,
  onPickKey,
  onQueue,
}: PrefsEditorProps) {
  const {t} = useTranslation();
  const mode = pref.mode ?? MODE_DISABLE;
  const showSteps = mode !== MODE_SPRING && mode !== MODE_SWITCH;
  const showTorque = mode !== MODE_DISABLE;
  const showKeybind = pref.kind === FUNCTION_KEYBIND;

  return (
    <>
      <Field>
        <span>{t('Customize')}</span>
        <FieldBody>
          <Checkbox
            checked={pref.active}
            disabled={disabled}
            onChange={(e) =>
              onQueue({
                layerId: pref.layerId,
                active: e.currentTarget.checked,
              })
            }
          />
          <span>{pref.active ? t('On') : t('Off')}</span>
        </FieldBody>
      </Field>
      <Field>
        <span>{t('Mode')}</span>
        <FieldBody>
          <Segmented>
            {modes.map((item) => (
              <SmallButton
                key={item.value}
                type="button"
                $active={mode === item.value}
                disabled={disabled || !pref.active}
                onClick={() =>
                  onQueue({
                    layerId: pref.layerId,
                    active: true,
                    mode: item.value,
                  })
                }
              >
                {t(item.label)}
              </SmallButton>
            ))}
          </Segmented>
        </FieldBody>
      </Field>
      {showKeybind && (
        <Field>
          <span>{t('Keybind')}</span>
          <FieldBody>
            <SmallButton
              type="button"
              disabled={disabled}
              onClick={() => onPickKey('keyUp')}
            >
              {t('Up key')}: {formatKeycode(pref.keyUp)}
            </SmallButton>
            <SmallButton
              type="button"
              disabled={disabled}
              onClick={() => onPickKey('keyDown')}
            >
              {t('Down key')}: {formatKeycode(pref.keyDown)}
            </SmallButton>
          </FieldBody>
        </Field>
      )}
      {showSteps && (
        <Field>
          <span>{t('Steps')}</span>
          <FieldBody>
            <Range
              min={8}
              max={96}
              value={pref.ppr ?? 24}
              disabled={disabled || !pref.active}
              onChange={(e) =>
                onQueue({
                  layerId: pref.layerId,
                  active: true,
                  ppr: e.currentTarget.valueAsNumber,
                })
              }
            />
            <output>{pref.ppr ?? 24}</output>
          </FieldBody>
        </Field>
      )}
      {showTorque && (
        <Field>
          <span>{t('Torque')}</span>
          <FieldBody>
            <Range
              min={0}
              max={3}
              step={0.1}
              value={pref.torqueLimit ?? 0}
              disabled={disabled || !pref.active}
              onChange={(e) =>
                onQueue({
                  layerId: pref.layerId,
                  active: true,
                  torqueLimit: e.currentTarget.valueAsNumber,
                })
              }
            />
            <output>{(pref.torqueLimit ?? 0).toFixed(1)}</output>
          </FieldBody>
        </Field>
      )}
    </>
  );
}
