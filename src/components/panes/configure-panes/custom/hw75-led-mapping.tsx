import {useEffect, useRef, useState} from 'react';
import type {KeyboardEvent} from 'react';
import styled from 'styled-components';
import type {VIAKey} from '@the-via/reader';
import type {KeyboardAPI} from 'src/utils/keyboard-api';
import {AccentButton, PrimaryAccentButton} from '../../../inputs/accent-button';
import {ControlRow} from '../../grid';
import {
  getHW75LedDiagramPosition,
  getHW75LedRegion,
  HW75LedMap,
  readHW75LedLayout,
  remapHW75LedIndex,
  type HW75LedPosition,
} from './hw75-led-map';

const ZONES = ['Unassigned', 'Top', 'Bottom', 'Right strip'];

const Editor = styled.div`
  width: 100%;
  max-width: 960px;
  color: var(--color_label);
  font-size: 16px;
  line-height: 1.5;

  button,
  select {
    font-size: 16px;
    height: 34px;
    line-height: 32px;
    min-width: 0;
    padding: 0 10px;
  }

  select {
    background: var(--bg_control);
    color: var(--color_accent);
    border: 1px solid var(--color_accent);
    border-radius: 5px;
  }

  :focus-visible {
    outline: 2px solid var(--color_label-highlighted);
    outline-offset: 2px;
  }

  [role='alert'] {
    color: var(--color_error);
  }
`;

const Row = styled(ControlRow)`
  align-items: center;
  justify-content: flex-start;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 0;
  line-height: 1.4;
`;

const KeyboardMap = styled.svg`
  display: block;
  width: 100%;
  height: auto;
  margin: 8px 0;
  border: 1px solid var(--color_accent);
  border-radius: 8px;
  background: var(--bg_control);

  .keycap {
    fill: rgba(128, 128, 128, 0.16);
    stroke: var(--color_accent);
    stroke-width: 0.35;
  }

  .led-marker {
    cursor: pointer;
  }

  .led-marker .led-hit-area {
    fill: transparent;
    pointer-events: all;
  }

  .led-marker:focus .led-dot {
    stroke: var(--color_label-highlighted);
    stroke-width: 1.4;
  }

  .led-label {
    fill: white;
    font-size: 2.8px;
    font-weight: 700;
    pointer-events: none;
    text-anchor: middle;
    dominant-baseline: central;
  }
`;

const UnclassifiedList = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 0;
`;

const ZONE_COLORS = ['#64748b', '#2878b8', '#d18723', '#8a5db0'];
const KEY_UNIT_WIDTH = 13;
const KEY_UNIT_HEIGHT = 10;
const KEYBOARD_Y_OFFSET = 14;
const LED_HIT_RADIUS = 6;
const LED_BOTTOM_HIT_RADIUS = 3.5;
const LED_MARKER_RADIUS = 3.4;
const LED_SELECTED_RADIUS = 4.2;

function HW75LedDiagram({
  leds,
  keyLayout,
  selectedSlot,
  slotToLedIndex,
  zones,
  busy,
  calibration,
  onSelect,
}: {
  leds: readonly HW75LedPosition[];
  keyLayout: readonly VIAKey[];
  selectedSlot: number;
  slotToLedIndex: readonly number[];
  zones: readonly number[];
  busy: boolean;
  calibration: boolean;
  onSelect: (slot: number, identify?: boolean) => void;
}) {
  const byRegion = {
    top: leds.filter((led) => getHW75LedRegion(led) === 'top'),
    bottom: leds.filter((led) => getHW75LedRegion(led) === 'bottom'),
    right: leds.filter((led) => getHW75LedRegion(led) === 'right'),
    unclassified: leds.filter(
      (led) => getHW75LedRegion(led) === 'unclassified',
    ),
  };
  const keys = keyLayout.filter(({row, col}) => row !== 5 || col < 10);
  const keyboardWidth = Math.max(...keys.map(({x, w}) => x + w));
  const mappedLeds = [...byRegion.top, ...byRegion.bottom, ...byRegion.right];

  return (
    <>
      <p>
        Circles are fixed physical positions; each label shows the assigned RGB
        LED index. Click a circle to identify its LED
        {calibration
          ? ', then change the actual index below to calibrate it. Assignments swap automatically so each LED remains unique.'
          : ', then assign a zone below.'}{' '}
        Zone colors follow the assigned LED. The bottom strip has 11 LEDs above
        the F row and two extending down each side. TouchBar keys are omitted,
        and positions 100–103 remain visible below the map.
      </p>
      <KeyboardMap
        viewBox="-8 -14 248 106"
        role="group"
        aria-label="HW75 keyboard LED positions"
      >
        <g aria-hidden="true">
          {keys.map((key) => (
            <rect
              key={`${key.row},${key.col}`}
              className="keycap"
              x={key.x * KEY_UNIT_WIDTH}
              y={key.y * KEY_UNIT_HEIGHT + KEYBOARD_Y_OFFSET}
              width={key.w * KEY_UNIT_WIDTH - 1}
              height={key.h * KEY_UNIT_HEIGHT - 1}
              rx="1"
            />
          ))}
        </g>
        {mappedLeds.map((led) => {
          const region = getHW75LedRegion(led);
          const {x, y} = getHW75LedDiagramPosition(
            led,
            keyboardWidth * KEY_UNIT_WIDTH,
            KEY_UNIT_WIDTH,
          );
          const ledIndex = slotToLedIndex[led.slot];
          const label = `Position ${led.slot}, RGB LED ${ledIndex}, firmware coordinates (${led.x}, ${led.y}), ${ZONES[zones[ledIndex]]}`;
          return (
            <g
              key={led.slot}
              className="led-marker"
              role="button"
              tabIndex={busy ? -1 : 0}
              aria-label={label}
              aria-pressed={selectedSlot === led.slot}
              aria-disabled={busy}
              onClick={() => !busy && onSelect(led.slot, true)}
              onKeyDown={(event: KeyboardEvent<SVGGElement>) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  if (!busy) onSelect(led.slot, true);
                }
              }}
            >
              <title>{label}</title>
              <circle
                className="led-hit-area"
                cx={x}
                cy={y}
                r={region === 'bottom' ? LED_BOTTOM_HIT_RADIUS : LED_HIT_RADIUS}
                fill="transparent"
                pointerEvents="all"
              />
              <circle
                className="led-dot"
                cx={x}
                cy={y}
                r={
                  selectedSlot === led.slot
                    ? LED_SELECTED_RADIUS
                    : LED_MARKER_RADIUS
                }
                fill={ZONE_COLORS[zones[ledIndex]]}
                stroke="white"
                strokeWidth={selectedSlot === led.slot ? 1.2 : 0.45}
              />
              <text className="led-label" x={x} y={y}>
                {ledIndex}
              </text>
            </g>
          );
        })}
      </KeyboardMap>
      <p>
        Top {byRegion.top.length} · Bottom {byRegion.bottom.length} · Right
        strip {byRegion.right.length} · Unclassified {byRegion.unclassified.length}
      </p>
      {byRegion.unclassified.length > 0 && (
        <UnclassifiedList aria-label="Unclassified LED positions">
          {byRegion.unclassified.map((led) => {
            const ledIndex = slotToLedIndex[led.slot];
            return (
              <AccentButton
                key={led.slot}
                disabled={busy}
                aria-pressed={selectedSlot === led.slot}
                onClick={() => onSelect(led.slot, true)}
              >
                Position {led.slot} — LED {ledIndex} — {ZONES[zones[ledIndex]]}
              </AccentButton>
            );
          })}
        </UnclassifiedList>
      )}
    </>
  );
}

export function HW75LedMapping({
  api,
  keyLayout,
  calibration = false,
}: {
  api: KeyboardAPI;
  keyLayout: readonly VIAKey[];
  calibration?: boolean;
}) {
  const [mapping, setMapping] = useState<HW75LedMap>();
  const [ledLayout, setLedLayout] = useState<readonly HW75LedPosition[]>();
  const [draftZones, setDraftZones] = useState<readonly number[]>();
  const [draftCalibration, setDraftCalibration] = useState<readonly number[]>();
  const [slot, setSlot] = useState(0);
  const [pending, setPending] = useState('Reading LED mapping…');
  const [error, setError] = useState('');
  const [zoneSaveState, setZoneSaveState] = useState<'verified' | 'failed'>();
  const [calibrationSaveState, setCalibrationSaveState] =
    useState<'verified' | 'failed'>();
  const [identifying, setIdentifying] = useState(false);
  const timer = useRef<number>();

  function reportError(reason: unknown) {
    setError(reason instanceof Error ? reason.message : String(reason));
  }

  async function run(message: string, operation: () => Promise<void>) {
    setPending(message);
    setError('');
    try {
      await operation();
    } catch (reason) {
      reportError(reason);
    } finally {
      setPending('');
    }
  }

  function load() {
    return run('Reading LED mapping…', async () => {
      const [nextMapping, nextLayout] = await Promise.all([
        HW75LedMap.load(api),
        readHW75LedLayout(api),
      ]);
      setMapping(nextMapping);
      setLedLayout(nextLayout);
    });
  }

  useEffect(() => {
    void load();
  }, [api]);

  function clearProbe() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    setIdentifying(false);
  }

  async function stop() {
    if (timer.current === undefined) return;
    clearProbe();
    await mapping?.identify(null);
  }

  useEffect(() => {
    if (!mapping) return;
    const leave = () => void stop().catch(reportError);
    const onVisibilityChange = () => {
      if (document.hidden) leave();
    };
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', leave);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      leave();
    };
  }, [mapping]);

  if (!mapping || !ledLayout) {
    return (
      <Editor>
        {pending && <p role="status">{pending}</p>}
        {error && <p role="alert">{error}</p>}
        {(draftZones || draftCalibration) && (
          <p>Save not verified. Reload to check without losing edits.</p>
        )}
        {!pending && <AccentButton onClick={load}>Reload mapping</AccentButton>}
      </Editor>
    );
  }

  const busy = !!pending;
  const zones = draftZones ?? mapping.zones;
  const slotToLedIndex = draftCalibration ?? mapping.slotToLedIndex;
  const ledIndex = slotToLedIndex[slot];
  const zoneChanges = zones.filter((zone, i) => zone !== mapping.zones[i]).length;
  const calibrationChanges = slotToLedIndex.filter(
    (index, position) => index !== mapping.slotToLedIndex[position],
  ).length;
  const last = slot === ledLayout.length - 1;
  const retryZones = zoneSaveState === 'failed';
  const retryCalibration = calibrationSaveState === 'failed';
  const canSaveZones = !busy && (zoneChanges > 0 || retryZones);
  const canSaveCalibration = !busy && (calibrationChanges > 0 || retryCalibration);

  const identify = (actualLedIndex: number) =>
    void run(`Identifying LED ${actualLedIndex}…`, async () => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(clearProbe, 15000);
      setIdentifying(true);
      try {
        await mapping.identify(actualLedIndex);
      } catch (reason) {
        await stop();
        throw reason;
      }
    });

  const select = (nextSlot: number, light = identifying) => {
    setSlot(nextSlot);
    if (light) identify(slotToLedIndex[nextSlot]);
  };

  const assignLedIndex = (actualLedIndex: number) => {
    const calibration = remapHW75LedIndex(
      slotToLedIndex,
      slot,
      actualLedIndex,
    );
    setDraftCalibration(calibration);
    if (!retryCalibration) setCalibrationSaveState(undefined);
    identify(actualLedIndex);
  };

  const assignZone = (zone: number) => {
    const edited = zones.slice();
    edited[ledIndex] = zone;
    setDraftZones(edited);
    if (!retryZones) setZoneSaveState(undefined);
    if (!last) select(slot + 1);
  };

  const saveZones = () =>
    run('Saving and verifying zone mapping…', async () => {
      await stop();
      try {
        setMapping(await mapping.save(zones));
        setDraftZones(undefined);
        setZoneSaveState('verified');
      } catch (reason) {
        setZoneSaveState('failed');
        setMapping(undefined);
        throw reason;
      }
    });

  const saveCalibration = () =>
    run('Saving and verifying LED calibration…', async () => {
      await stop();
      try {
        setMapping(await mapping.saveCalibration(slotToLedIndex));
        setDraftCalibration(undefined);
        setCalibrationSaveState('verified');
      } catch (reason) {
        setCalibrationSaveState('failed');
        setMapping(undefined);
        throw reason;
      }
    });

  return (
    <Editor aria-busy={busy}>
      <p>
        Identify one LED at a time in dim white. Identification stops after 15
        seconds of inactivity. Leave uncertain LEDs unassigned to follow global
        lighting.
      </p>
      <HW75LedDiagram
        leds={ledLayout}
        keyLayout={keyLayout}
        selectedSlot={slot}
        slotToLedIndex={slotToLedIndex}
        zones={zones}
        busy={busy}
        calibration={calibration}
        onSelect={select}
      />
      <Row>
        <label>
          Physical position{' '}
          <select
            disabled={busy}
            value={slot}
            onChange={(event) => select(Number(event.target.value), false)}
          >
            {ledLayout.map((position) => (
              <option key={position.slot} value={position.slot}>
                Position {position.slot} — LED {slotToLedIndex[position.slot]}
              </option>
            ))}
          </select>
        </label>
        {calibration && (
          <label>
            Actual RGB LED index{' '}
            <select
              disabled={busy}
              value={ledIndex}
              onChange={(event) => assignLedIndex(Number(event.target.value))}
            >
              {slotToLedIndex.map((_, actualLedIndex) => (
                <option key={actualLedIndex} value={actualLedIndex}>
                  LED {actualLedIndex}
                </option>
              ))}
            </select>
          </label>
        )}
        <AccentButton
          disabled={busy || slot === 0}
          onClick={() => select(slot - 1)}
        >
          Previous position
        </AccentButton>
        <AccentButton
          disabled={busy || last}
          onClick={() => select(slot + 1)}
        >
          Next position
        </AccentButton>
        <AccentButton
          disabled={busy}
          onClick={() =>
            identifying
              ? run('Stopping identification…', stop)
              : select(slot, true)
          }
        >
          {identifying ? 'Stop identifying' : 'Identify assigned LED'}
        </AccentButton>
      </Row>
      {!calibration && (
        <Row>
          {last ? 'Assign zone' : 'Assign zone & next position'}
          {ZONES.map((name, zone) => (
            <AccentButton
              key={name}
              disabled={busy}
              onClick={() => assignZone(zone)}
            >
              {name}
            </AccentButton>
          ))}
        </Row>
      )}
      {!calibration && (
        <Row>
          {zones.filter(Boolean).length} / {zones.length} LEDs assigned to zones ·{' '}
          {retryZones
            ? 'Save not verified'
            : `${zoneChanges} unsaved zone changes`}
          <AccentButton
            disabled={busy || (!draftZones && !retryZones)}
            onClick={() => {
              setDraftZones(undefined);
              setZoneSaveState(undefined);
            }}
          >
            Discard zone changes
          </AccentButton>
          <PrimaryAccentButton disabled={!canSaveZones} onClick={saveZones}>
            {retryZones ? 'Retry zone save' : 'Save zones'}
          </PrimaryAccentButton>
        </Row>
      )}
      {calibration && (
        <Row>
          {calibrationChanges} position-to-index assignments changed ·{' '}
          {retryCalibration
            ? 'Save not verified'
            : `${calibrationChanges} unsaved`}
          <AccentButton
            disabled={busy || (!draftCalibration && !retryCalibration)}
            onClick={() => {
              setDraftCalibration(undefined);
              setCalibrationSaveState(undefined);
            }}
          >
            Discard calibration
          </AccentButton>
          <PrimaryAccentButton
            disabled={!canSaveCalibration}
            onClick={saveCalibration}
          >
            {retryCalibration ? 'Retry calibration save' : 'Save calibration'}
          </PrimaryAccentButton>
        </Row>
      )}
      <div role="status">
        {pending ||
          (zoneSaveState === 'verified' && 'Zone mapping saved and verified.') ||
          (calibrationSaveState === 'verified' &&
            'LED calibration saved and verified.')}
      </div>
      {error && <div role="alert">{error}</div>}
    </Editor>
  );
}
