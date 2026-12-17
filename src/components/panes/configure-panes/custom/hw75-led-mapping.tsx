import {useEffect, useRef, useState} from 'react';
import type {KeyboardEvent} from 'react';
import styled from 'styled-components';
import type {VIAKey} from '@the-via/reader';
import type {KeyboardAPI} from 'src/utils/keyboard-api';
import {AccentButton, PrimaryAccentButton} from '../../../inputs/accent-button';
import {ControlRow} from '../../grid';
import {
  getHW75LedKeyCenter,
  getHW75LedRegion,
  HW75LedMap,
  readHW75LedLayout,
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
  matrixColumns,
  selectedIndex,
  zones,
  busy,
  onSelect,
}: {
  leds: readonly HW75LedPosition[];
  keyLayout: readonly VIAKey[];
  matrixColumns: number;
  selectedIndex: number;
  zones: readonly number[];
  busy: boolean;
  onSelect: (index: number, identify?: boolean) => void;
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
        Click a numbered LED to identify it. Matrix LEDs are centered on their
        matching VIA keys; the bottom strip has 11 LEDs across the F row with
        two LEDs extending down each side. TouchBar keys are omitted, and LEDs
        100–103 stay visible below the map as unclassified.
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
          const keyCenter = getHW75LedKeyCenter(led, keys, matrixColumns);
          const x = keyCenter
            ? keyCenter.x * KEY_UNIT_WIDTH
            : (led.x / 224) * keyboardWidth * KEY_UNIT_WIDTH +
              (region === 'right' ? KEY_UNIT_WIDTH : 0);
          const y = keyCenter
            ? keyCenter.y * KEY_UNIT_HEIGHT + KEYBOARD_Y_OFFSET
            : region === 'bottom'
              ? led.y * 2 - 8
              : led.y + KEYBOARD_Y_OFFSET;
          const matrixPosition =
            led.matrixCode === null
              ? ''
              : `, matrix row ${Math.floor(led.matrixCode / matrixColumns)}, column ${led.matrixCode % matrixColumns}`;
          const label = `LED ${led.index}${matrixPosition}, ${ZONES[zones[led.index]]}`;
          return (
            <g
              key={led.index}
              className="led-marker"
              role="button"
              tabIndex={busy ? -1 : 0}
              aria-label={label}
              aria-pressed={selectedIndex === led.index}
              aria-disabled={busy}
              onClick={() => !busy && onSelect(led.index, true)}
              onKeyDown={(event: KeyboardEvent<SVGGElement>) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  if (!busy) onSelect(led.index, true);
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
                  selectedIndex === led.index
                    ? LED_SELECTED_RADIUS
                    : LED_MARKER_RADIUS
                }
                fill={ZONE_COLORS[zones[led.index]]}
                stroke="white"
                strokeWidth={selectedIndex === led.index ? 1.2 : 0.45}
              />
              <text className="led-label" x={x} y={y}>
                {led.index}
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
        <UnclassifiedList aria-label="Unclassified LEDs">
          {byRegion.unclassified.map((led) => (
            <AccentButton
              key={led.index}
              disabled={busy}
              aria-pressed={selectedIndex === led.index}
              onClick={() => onSelect(led.index, true)}
            >
              LED {led.index} — {ZONES[zones[led.index]]}
            </AccentButton>
          ))}
        </UnclassifiedList>
      )}
    </>
  );
}

export function HW75LedMapping({
  api,
  keyLayout,
  matrixColumns,
}: {
  api: KeyboardAPI;
  keyLayout: readonly VIAKey[];
  matrixColumns: number;
}) {
  const [mapping, setMapping] = useState<HW75LedMap>();
  const [ledLayout, setLedLayout] = useState<readonly HW75LedPosition[]>();
  const [draft, setDraft] = useState<readonly number[]>();
  const [index, setIndex] = useState(0);
  const [pending, setPending] = useState('Reading LED mapping…');
  const [error, setError] = useState('');
  const [saveState, setSaveState] = useState<'verified' | 'failed'>();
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
        {draft && (
          <p>Save not verified. Reload to check without losing edits.</p>
        )}
        {!pending && <AccentButton onClick={load}>Reload mapping</AccentButton>}
      </Editor>
    );
  }

  const busy = !!pending;
  const zones = draft ?? mapping.zones;
  const changes = zones.filter((zone, i) => zone !== mapping.zones[i]).length;
  const last = index === zones.length - 1;
  // A failed commit can still leave the edited values in the keyboard's RAM.
  const retry = saveState === 'failed';
  const canSave = !busy && (changes > 0 || retry);

  const select = (next: number, light = identifying) => {
    setIndex(next);
    if (!light) return;
    void run(`Identifying LED ${next}…`, async () => {
      // Arm cleanup before sending, even if the tab closes during the request.
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(clearProbe, 15000);
      setIdentifying(true);
      try {
        await mapping.identify(next);
      } catch (reason) {
        await stop();
        throw reason;
      }
    });
  };

  const assign = (zone: number) => {
    const edited = zones.slice();
    edited[index] = zone;
    setDraft(edited);
    if (!retry) setSaveState(undefined);
    if (!last) select(index + 1);
  };

  const save = () =>
    run('Saving and verifying LED mapping…', async () => {
      await stop();
      try {
        setMapping(await mapping.save(zones));
        setDraft(undefined);
        setSaveState('verified');
      } catch (reason) {
        setSaveState('failed');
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
        matrixColumns={matrixColumns}
        selectedIndex={index}
        zones={zones}
        busy={busy}
        onSelect={select}
      />
      <Row>
        <label>
          LED index{' '}
          <select
            disabled={busy}
            value={index}
            onChange={(event) => select(Number(event.target.value))}
          >
            {zones.map((zone, i) => (
              <option key={i} value={i}>
                {i} — {ZONES[zone]}
              </option>
            ))}
          </select>
        </label>
        <AccentButton
          disabled={busy || index === 0}
          onClick={() => select(index - 1)}
        >
          Previous
        </AccentButton>
        <AccentButton disabled={busy || last} onClick={() => select(index + 1)}>
          Next
        </AccentButton>
        <AccentButton
          disabled={busy}
          onClick={() =>
            identifying
              ? run('Stopping identification…', stop)
              : select(index, true)
          }
        >
          {identifying ? 'Stop identifying' : 'Start identifying'}
        </AccentButton>
      </Row>
      <Row>
        {last ? 'Assign' : 'Assign & next'}
        {ZONES.map((name, zone) => (
          <AccentButton key={name} disabled={busy} onClick={() => assign(zone)}>
            {name}
          </AccentButton>
        ))}
      </Row>
      <Row>
        {zones.filter(Boolean).length} / {zones.length} assigned ·{' '}
        {retry ? 'Save not verified' : `${changes} unsaved`}
        <AccentButton
          disabled={!canSave}
          onClick={() => {
            setDraft(undefined);
            setSaveState(undefined);
          }}
        >
          Discard changes
        </AccentButton>
        <PrimaryAccentButton disabled={!canSave} onClick={save}>
          {retry ? 'Retry save' : 'Save mapping'}
        </PrimaryAccentButton>
      </Row>
      <div role="status">
        {pending || (saveState === 'verified' && 'Mapping saved and verified.')}
      </div>
      {error && <div role="alert">{error}</div>}
    </Editor>
  );
}
