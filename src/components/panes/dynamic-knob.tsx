import {DragEvent, useCallback, useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import {useAppSelector} from 'src/store/hooks';
import {getBasicKeyToByte} from 'src/store/definitionsSlice';
import {anyKeycodeToString} from 'src/utils/advanced-keys';
import {isKeybindKeycode} from 'src/utils/keybind-keycode';
import {
  DEFAULT_KNOB_ICON,
  KNOB_ICONS,
  knobIconGlyph,
  knobIconLabel,
} from 'src/utils/knob-icons';
import {
  type DynamicDriver,
  type KnobConfig,
  type KnobMode,
  type KnobPref,
  type KnobPrefUpdate,
  type MotorState,
} from 'src/utils/zmkx';
import {KNOB_LAYER_NAME_MAX_BYTES} from 'src/utils/zmkx-protocol';
import {KeycodePane} from './configure-panes/keycode';
import {
  Chart,
  Checkbox,
  ControlRow,
  ErrorMessage,
  Field,
  FieldBody,
  Hint,
  Metric,
  MetricGrid,
  MetricLabel,
  MetricValue,
  Notice,
  Panel,
  Range,
  Segmented,
  SmallButton,
  StatusMessage,
  TabButton,
  Tabs,
} from './dynamic-ui';

const MODE_DISABLE = 0;
const MODE_INERTIA = 1;
const MODE_ENCODER = 2;
const MODE_SPRING = 3;
const MODE_DAMPED = 4;
const MODE_SPIN = 5;
const MODE_RATCHET = 6;
const MODE_SWITCH = 7;

const DEMO_MODES: readonly {value: KnobMode; label: string}[] = [
  {value: MODE_INERTIA, label: 'Inertia'},
  {value: MODE_ENCODER, label: 'Encoder'},
  {value: MODE_SPRING, label: 'Spring'},
  {value: MODE_DAMPED, label: 'Damped'},
  {value: MODE_SPIN, label: 'Spin'},
  {value: MODE_RATCHET, label: 'Ratchet'},
  {value: MODE_SWITCH, label: 'Switch'},
];

const PREF_MODES: readonly {value: KnobMode; label: string}[] = [
  {value: MODE_DISABLE, label: 'Disable'},
  {value: MODE_INERTIA, label: 'Inertia'},
  {value: MODE_ENCODER, label: 'Encoder'},
  {value: MODE_SPRING, label: 'Spring'},
  {value: MODE_SWITCH, label: 'Switch'},
];

const ChartLegend = styled.div`
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  font-size: 13px;
  opacity: 0.9;
`;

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

const FunctionButtonContent = styled.span`
  display: inline-flex;
  gap: 6px;
  align-items: center;
`;

const IconGlyph = styled.span<{$size?: number}>`
  display: inline-block;
  font-family: 'HW75 Icons';
  font-size: ${({$size}) => $size ?? 18}px;
  line-height: 1;
  font-style: normal;
  font-weight: normal;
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

const NameInput = styled.input`
  min-width: 160px;
  height: 34px;
  box-sizing: border-box;
  padding: 0 10px;
  border: 1px solid var(--border_color_cell);
  border-radius: 5px;
  background: var(--bg_outside-accent);
  color: var(--color_label-highlighted);
  font-family: inherit;
  font-size: 14px;

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }
  &:focus {
    outline: 2px solid var(--color_accent);
    outline-offset: 1px;
  }
`;

const NameError = styled.span`
  color: var(--color_error, #d15e5e);
  font-size: 13px;
`;

const IconPickerDialog = styled.div`
  display: flex;
  flex-direction: column;
  width: min(900px, 100%);
  height: min(680px, 86vh);
  overflow: hidden;
  border: 1px solid var(--border_color_cell);
  border-radius: 8px;
  background: var(--bg_control);
  color: var(--color_label-highlighted);
`;

const IconPickerBody = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 16px;
`;

const IconPickerGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 8px;
`;

const IconChoice = styled.button<{$active?: boolean}>`
  display: grid;
  gap: 5px;
  justify-items: center;
  padding: 8px 4px;
  border: 1px solid
    ${({$active}) =>
      $active ? 'var(--color_accent)' : 'var(--border_color_cell)'};
  border-radius: 6px;
  background: ${({$active}) =>
    $active ? 'var(--bg_outside-accent)' : 'transparent'};
  color: var(--color_label-highlighted);
  cursor: pointer;
  font-family: inherit;
  font-size: 11px;
  line-height: 1.2;
  text-align: center;

  &:hover,
  &:focus-visible {
    border-color: var(--color_accent);
  }
  &:focus-visible {
    outline: 2px solid var(--color_accent);
    outline-offset: 1px;
  }
`;

const LegendItem = styled.span<{$color: string}>`
  &::before {
    content: '';
    display: inline-block;
    width: 9px;
    height: 9px;
    margin-right: 6px;
    border-radius: 50%;
    background: ${({$color}) => $color};
  }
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

const textEncoder = new TextEncoder();

const MOUSE_KEY_NAMES = [
  'Mouse ↑',
  'Mouse ↓',
  'Mouse ←',
  'Mouse →',
  'Mouse Btn1',
  'Mouse Btn2',
  'Mouse Btn3',
  'Mouse Btn4',
  'Mouse Btn5',
  'Mouse Btn6',
  'Mouse Btn7',
  'Mouse Btn8',
  'Mouse Wh ↑',
  'Mouse Wh ↓',
] as const;

function mouseKeycodeName(base: number) {
  if (base >= 0xcd && base <= 0xda) return MOUSE_KEY_NAMES[base - 0xcd];
  if (base >= 0xf0 && base <= 0xf8) return MOUSE_KEY_NAMES[base - 0xf0];
  if (base === 0xf9) return MOUSE_KEY_NAMES[12];
  if (base === 0xfa) return MOUSE_KEY_NAMES[13];
  return undefined;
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
  const [subtab, setSubtab] = useState<'prefs' | 'demo'>(
    hasPrefs ? 'prefs' : 'demo',
  );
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
  const reportError = useCallback(
    (message: string) => {
      if (alive.current && !signal.aborted) setError(message);
    },
    [signal],
  );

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
    const mouseName = mouseKeycodeName(code & 0xff);
    try {
      const name = anyKeycodeToString(code, basicKeyToByte, byteToKey);
      if (name) {
        return mouseName && name.startsWith('KC_MS_') ? mouseName : name;
      }
    } catch {
      // Fall through to the mouse fallback and hex formatting below.
    }
    if (mouseName) return mouseName;
    return `0x${code.toString(16).toUpperCase()}`;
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

  async function setDemo(demo: boolean) {
    setError('');
    const mode = demo ? MODE_INERTIA : MODE_ENCODER;
    try {
      const updated = await driver.knob.setDemoConfig({demo, mode});
      if (alive.current && !signal.aborted) setConfig(updated);
    } catch (err) {
      if (alive.current && !signal.aborted) {
        setError(errorMessage(err, 'Cannot change knob test mode.'));
      }
    }
  }

  async function changeDemoMode(mode: KnobMode) {
    setError('');
    try {
      const updated = await driver.knob.setDemoConfig({demo: true, mode});
      if (alive.current && !signal.aborted) setConfig(updated);
    } catch (err) {
      if (alive.current && !signal.aborted) {
        setError(errorMessage(err, 'Cannot change knob test mode.'));
      }
    }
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
  const showSpring = driver.supports('knobSpringReport');
  const showSwitch = driver.supports('knobProfileSwitch');
  const prefModes = PREF_MODES.filter(
    (mode) =>
      (mode.value !== MODE_SPRING || showSpring) &&
      (mode.value !== MODE_SWITCH || showSwitch),
  );
  const demoModes = DEMO_MODES.filter(
    (mode) => mode.value !== MODE_SWITCH || showSwitch,
  );
  const enabledPrefs = config.prefs.filter((pref) => !pref.disabled);
  const disabledPrefs = config.prefs.filter((pref) => pref.disabled);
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

  return (
    <div style={{display: 'grid', gap: '16px'}}>
      {hasPrefs && (
        <Tabs role="tablist">
          {(['prefs', 'demo'] as const).map((key) => (
            <TabButton
              key={key}
              type="button"
              role="tab"
              aria-selected={subtab === key}
              $active={subtab === key}
              onClick={() => {
                flushPref();
                setSubtab(key);
              }}
            >
              {key === 'prefs' ? t('Preferences') : t('Demo')}
            </TabButton>
          ))}
        </Tabs>
      )}
      {subtab === 'prefs' && hasPrefs ? (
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
                                <FunctionButtonContent>
                                  <IconGlyph aria-hidden="true">
                                    {knobIconGlyph(pref.icon)}
                                  </IconGlyph>
                                  <span>{name}</span>
                                </FunctionButtonContent>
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
                                <FunctionButtonContent>
                                  <IconGlyph aria-hidden="true">
                                    {knobIconGlyph(pref.icon)}
                                  </IconGlyph>
                                  <span>{name}</span>
                                </FunctionButtonContent>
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
        <KnobDemoPanel
          driver={driver}
          signal={signal}
          config={config}
          modes={demoModes}
          onToggleDemo={setDemo}
          onChangeMode={changeDemoMode}
          onError={reportError}
        />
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
  const [draftName, setDraftName] = useState(pref.layerName ?? '');
  const [nameError, setNameError] = useState('');
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const mode = pref.mode ?? MODE_DISABLE;
  const showSteps = mode !== MODE_SPRING && mode !== MODE_SWITCH;
  const showTorque = mode !== MODE_DISABLE;
  const iconGlyph = knobIconGlyph(pref.icon);
  const iconLabel =
    knobIconLabel(pref.icon ?? DEFAULT_KNOB_ICON) ?? t('Icon');
  const trimmedName = draftName.trim();
  const nameBytes = textEncoder.encode(trimmedName).length;

  useEffect(() => {
    setDraftName(pref.layerName ?? '');
    setNameError('');
  }, [pref.layerId, pref.layerName]);

  useEffect(() => {
    if (!iconPickerOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIconPickerOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [iconPickerOpen]);

  function changeName(value: string) {
    setDraftName(value);
    const bytes = textEncoder.encode(value.trim()).length;
    setNameError(
      bytes > KNOB_LAYER_NAME_MAX_BYTES
        ? t('Name is too long ({{bytes}}/{{max}} UTF-8 bytes).', {
            bytes,
            max: KNOB_LAYER_NAME_MAX_BYTES,
          })
        : '',
    );
  }

  function commitName() {
    const name = draftName.trim();
    if (!name) {
      setNameError(t('Name cannot be empty.'));
      return;
    }
    const bytes = textEncoder.encode(name).length;
    if (bytes > KNOB_LAYER_NAME_MAX_BYTES) {
      setNameError(
        t('Name is too long ({{bytes}}/{{max}} UTF-8 bytes).', {
          bytes,
          max: KNOB_LAYER_NAME_MAX_BYTES,
        }),
      );
      return;
    }
    setNameError('');
    setDraftName(name);
    if (name !== (pref.layerName ?? '')) {
      onQueue(
        {layerId: pref.layerId, active: pref.active, layerName: name},
        true,
      );
    }
  }

  return (
    <>
      <Field>
        <span>{t('Name')}</span>
        <FieldBody>
          <IconGlyph $size={20} aria-hidden="true">
            {iconGlyph}
          </IconGlyph>
          <NameInput
            type="text"
            value={draftName}
            disabled={disabled}
            aria-invalid={Boolean(nameError)}
            onChange={(e) => changeName(e.currentTarget.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setDraftName(pref.layerName ?? '');
                setNameError('');
              }
            }}
          />
          <span>
            {nameBytes}/{KNOB_LAYER_NAME_MAX_BYTES}
          </span>
          {nameError && <NameError role="alert">{nameError}</NameError>}
        </FieldBody>
      </Field>
      <Field>
        <span>{t('Icon')}</span>
        <FieldBody>
          <SmallButton
            type="button"
            disabled={disabled}
            onClick={() => setIconPickerOpen(true)}
          >
            <FunctionButtonContent>
              <IconGlyph aria-hidden="true">{iconGlyph}</IconGlyph>
              <span>{iconLabel}</span>
            </FunctionButtonContent>
          </SmallButton>
        </FieldBody>
      </Field>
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
      {iconPickerOpen && (
        <KeyPickerOverlay
          role="dialog"
          aria-modal="true"
          aria-label={t('Choose icon')}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setIconPickerOpen(false);
          }}
        >
          <IconPickerDialog>
            <KeyPickerHeader>
              <strong>{t('Choose icon')}</strong>
              <SmallButton
                type="button"
                onClick={() => setIconPickerOpen(false)}
              >
                {t('Close')}
              </SmallButton>
            </KeyPickerHeader>
            <IconPickerBody>
              <IconPickerGrid>
                {KNOB_ICONS.map((icon) => (
                  <IconChoice
                    key={icon.codepoint}
                    type="button"
                    $active={pref.icon === icon.codepoint}
                    aria-pressed={pref.icon === icon.codepoint}
                    title={`${icon.label} (U+${icon.codepoint
                      .toString(16)
                      .toUpperCase()})`}
                    onClick={() => {
                      onQueue(
                        {
                          layerId: pref.layerId,
                          active: true,
                          icon: icon.codepoint,
                        },
                        true,
                      );
                      setIconPickerOpen(false);
                    }}
                  >
                    <IconGlyph $size={22} aria-hidden="true">
                      {String.fromCodePoint(icon.codepoint)}
                    </IconGlyph>
                    <span>{icon.label}</span>
                  </IconChoice>
                ))}
              </IconPickerGrid>
            </IconPickerBody>
          </IconPickerDialog>
        </KeyPickerOverlay>
      )}
    </>
  );
}

type DemoProps = {
  driver: DynamicDriver;
  signal: AbortSignal;
  config: KnobConfig;
  modes: readonly {value: KnobMode; label: string}[];
  onToggleDemo: (demo: boolean) => void;
  onChangeMode: (mode: KnobMode) => void;
  onError: (message: string) => void;
};

function KnobDemoPanel({
  driver,
  signal,
  config,
  modes,
  onToggleDemo,
  onChangeMode,
  onError,
}: DemoProps) {
  const {t} = useTranslation();
  const [motor, setMotor] = useState<MotorState>();
  const [history, setHistory] = useState<MotorState[]>([]);
  const angleCanvas = useRef<HTMLCanvasElement>(null);
  const velocityCanvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    async function poll() {
      if (cancelled || signal.aborted) return;
      try {
        const state = await driver.motor.getState();
        if (cancelled) return;
        setMotor(state);
        setHistory((previous) => {
          const next = [...previous, state];
          if (next.length > 250) next.shift();
          return next;
        });
      } catch (err) {
        if (!cancelled && !signal.aborted) {
          onError(errorMessage(err, 'Cannot read knob motor state.'));
        }
        return;
      }
      if (!cancelled) timer = window.setTimeout(poll, 50);
    }
    poll();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [driver, signal, onError]);

  useEffect(() => {
    drawAngleChart(angleCanvas.current, history);
    drawVelocityChart(velocityCanvas.current, history);
  }, [history]);

  const precision = (value: number | undefined, digits: number) =>
    value === undefined ? '---' : value.toFixed(digits);
  const controlMode =
    motor?.controlMode === 0
      ? t('Torque')
      : motor?.controlMode === 1
        ? t('Velocity')
        : motor?.controlMode === 2
          ? t('Angle')
          : '---';
  const targetAngle =
    motor?.controlMode === 2
      ? `${precision(radToDeg(radNorm(motor.targetAngle)), 1)}°`
      : '---';

  return (
    <Panel>
      <h2>{t('Test mode')}</h2>
      <Field>
        <span>{t('Test mode')}</span>
        <FieldBody>
          <Checkbox
            checked={config.demo}
            onChange={(e) => onToggleDemo(e.currentTarget.checked)}
          />
          <span>{config.demo ? t('On') : t('Off')}</span>
        </FieldBody>
      </Field>
      <Notice>
        {t(
          'This feature is only for testing the motor in different modes. When enabled, the knob will pause reporting keys to prevent accidental input.',
        )}
      </Notice>
      <Segmented>
        {modes.map((item) => (
          <SmallButton
            key={item.value}
            type="button"
            $active={config.mode === item.value}
            disabled={!config.demo}
            onClick={() => onChangeMode(item.value)}
          >
            {t(item.label)}
          </SmallButton>
        ))}
      </Segmented>
      <MetricGrid>
        <Metric>
          <MetricLabel>{t('Control mode')}</MetricLabel>
          <MetricValue>{controlMode}</MetricValue>
        </Metric>
        <Metric>
          <MetricLabel>{t('Current angle')}</MetricLabel>
          <MetricValue>
            {motor
              ? `${precision(radToDeg(radNorm(motor.currentAngle)), 1)}°`
              : '---'}
          </MetricValue>
        </Metric>
        <Metric>
          <MetricLabel>{t('Current velocity')}</MetricLabel>
          <MetricValue>
            {motor ? `${precision(motor.currentVelocity, 2)} rad/s` : '---'}
          </MetricValue>
        </Metric>
        <Metric>
          <MetricLabel>{t('Target angle')}</MetricLabel>
          <MetricValue>{targetAngle}</MetricValue>
        </Metric>
        <Metric>
          <MetricLabel>{t('Target velocity')}</MetricLabel>
          <MetricValue>
            {motor ? `${precision(motor.targetVelocity, 2)} rad/s` : '---'}
          </MetricValue>
        </Metric>
        <Metric>
          <MetricLabel>{t('Target voltage')}</MetricLabel>
          <MetricValue>
            {motor ? `${precision(motor.targetVoltage, 3)} V` : '---'}
          </MetricValue>
        </Metric>
      </MetricGrid>
      <ControlRow>
        <ChartLegend>
          <LegendItem $color="#69b1ff">{t('Current angle')}</LegendItem>
          <LegendItem $color="#95de64">{t('Target angle')}</LegendItem>
        </ChartLegend>
      </ControlRow>
      <Chart ref={angleCanvas} width={960} height={180} />
      <ControlRow>
        <ChartLegend>
          <LegendItem $color="#ffd666">{t('Current velocity')}</LegendItem>
          <LegendItem $color="#ff7875">{t('Target velocity')}</LegendItem>
        </ChartLegend>
      </ControlRow>
      <Chart ref={velocityCanvas} width={960} height={180} />
    </Panel>
  );
}

function pathFor(
  context: CanvasRenderingContext2D,
  count: number,
  width: number,
  height: number,
  value: (index: number) => number | undefined,
) {
  context.beginPath();
  let started = false;
  const middle = height / 2;
  for (let index = 0; index < count; index++) {
    const sample = value(index);
    if (sample === undefined) {
      started = false;
      continue;
    }
    const x = count <= 1 ? width : (index / (count - 1)) * width;
    const y = middle - sample * height * 0.4;
    if (!started) {
      context.moveTo(x, y);
      started = true;
    } else {
      context.lineTo(x, y);
    }
  }
  context.stroke();
}

function prepareChart(canvas: HTMLCanvasElement | null) {
  if (!canvas) return;
  const context = canvas.getContext('2d');
  if (!context) return;
  const {width, height} = canvas;
  context.clearRect(0, 0, width, height);
  context.lineWidth = 2;
  context.strokeStyle = 'rgba(128, 128, 128, 0.35)';
  context.beginPath();
  for (let row = 1; row < 4; row++) {
    const y = (height / 4) * row;
    context.moveTo(0, y);
    context.lineTo(width, y);
  }
  context.stroke();
}

function drawAngleChart(
  canvas: HTMLCanvasElement | null,
  history: MotorState[],
) {
  prepareChart(canvas);
  if (!canvas) return;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.strokeStyle = '#69b1ff';
  pathFor(context, history.length, canvas.width, canvas.height, (index) =>
    Math.sin(history[index].currentAngle),
  );
  context.strokeStyle = '#95de64';
  pathFor(context, history.length, canvas.width, canvas.height, (index) =>
    history[index].controlMode === 2
      ? Math.sin(history[index].targetAngle)
      : undefined,
  );
}

function drawVelocityChart(
  canvas: HTMLCanvasElement | null,
  history: MotorState[],
) {
  prepareChart(canvas);
  if (!canvas) return;
  const context = canvas.getContext('2d');
  if (!context) return;
  const clamp = (value: number) => Math.max(-100, Math.min(100, value)) / 100;
  context.strokeStyle = '#ffd666';
  pathFor(context, history.length, canvas.width, canvas.height, (index) =>
    clamp(history[index].currentVelocity),
  );
  context.strokeStyle = '#ff7875';
  pathFor(context, history.length, canvas.width, canvas.height, (index) =>
    clamp(history[index].targetVelocity),
  );
}
