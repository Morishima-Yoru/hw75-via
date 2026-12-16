import {useEffect, useRef, useState} from 'react';
import styled from 'styled-components';
import type {KeyboardAPI} from 'src/utils/keyboard-api';
import {AccentButton, PrimaryAccentButton} from '../../../inputs/accent-button';
import {ControlRow} from '../../grid';
import {HW75LedMap} from './hw75-led-map';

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

export function HW75LedMapping({api}: {api: KeyboardAPI}) {
  const [mapping, setMapping] = useState<HW75LedMap>();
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
      setMapping(await HW75LedMap.load(api));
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

  if (!mapping) {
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
