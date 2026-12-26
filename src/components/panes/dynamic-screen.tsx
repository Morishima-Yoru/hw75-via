import {useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import type {
  DynamicDriver,
  ScreenConfig,
  ScreenConfigUpdate,
  ScreenLanguage,
  ScreenPage,
} from 'src/utils/zmkx';
import {findVuStyle, VU_STYLES} from 'src/utils/vu-styles';
import {
  ErrorMessage,
  Field,
  FieldBody,
  Hint,
  Panel,
  Range,
  Select,
  StatusMessage,
} from './dynamic-ui';

const PAGES: ReadonlyArray<{value: ScreenPage; label: string}> = [
  {value: 0, label: 'Knob Functions'},
  {value: 1, label: 'VU Meter'},
  {value: 2, label: 'Pet'},
];

const LANGUAGES: ReadonlyArray<{value: ScreenLanguage; label: string}> = [
  {value: 0, label: 'English'},
  {value: 1, label: '繁體中文'},
  {value: 2, label: '简体中文'},
];

type Props = {
  driver: DynamicDriver;
  signal: AbortSignal;
};

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.name === 'Error'
    ? error.message
    : fallback;
}

export function DynamicScreenTab({driver, signal}: Props) {
  const {t} = useTranslation();
  const [config, setConfig] = useState<ScreenConfig>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [styleBusy, setStyleBusy] = useState(false);
  const [styleError, setStyleError] = useState('');
  const alive = useRef(true);
  const updateVersion = useRef(0);
  const pendingUpdate = useRef<ScreenConfigUpdate>({});
  const updateTimer = useRef<number>();

  function flushUpdate() {
    if (updateTimer.current !== undefined) {
      window.clearTimeout(updateTimer.current);
      updateTimer.current = undefined;
    }
    const update = pendingUpdate.current;
    pendingUpdate.current = {};
    if (!Object.keys(update).length || signal.aborted) return;
    const version = updateVersion.current;
    driver.screen.setConfig(update).then(
      (updated) => {
        if (
          alive.current &&
          !signal.aborted &&
          version === updateVersion.current
        ) {
          setConfig(updated);
          setError('');
        }
      },
      (err) => {
        if (alive.current && !signal.aborted) {
          setError(errorMessage(err, 'Cannot update screen settings.'));
        }
      },
    );
  }

  function queueUpdate(update: ScreenConfigUpdate, immediate = false) {
    updateVersion.current++;
    setConfig((previous) => (previous ? {...previous, ...update} : previous));
    pendingUpdate.current = {...pendingUpdate.current, ...update};
    setError('');
    if (immediate) {
      flushUpdate();
    } else if (updateTimer.current === undefined) {
      updateTimer.current = window.setTimeout(flushUpdate, 100);
    }
  }

  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    setLoading(true);
    setError('');
    setStyleBusy(false);
    setStyleError('');
    (async () => {
      try {
        const next = await driver.screen.getConfig();
        if (!cancelled) setConfig(next);
      } catch (err) {
        if (!cancelled && !signal.aborted) {
          setError(errorMessage(err, 'Cannot read screen settings.'));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      alive.current = false;
      if (updateTimer.current !== undefined) {
        window.clearTimeout(updateTimer.current);
        updateTimer.current = undefined;
      }
      pendingUpdate.current = {};
    };
  }, [driver, signal]);

  async function applyVuStyle(id: number) {
    const next = VU_STYLES.find((style) => style.id === id);
    if (!next || styleBusy || signal.aborted) return;
    setStyleBusy(true);
    setStyleError('');
    try {
      await driver.screen.setVuStyle(next.id, next.program);
      if (alive.current && !signal.aborted) {
        setConfig((previous) =>
          previous ? {...previous, vuStyleId: next.id} : previous,
        );
      }
    } catch (err) {
      if (alive.current && !signal.aborted) {
        setStyleError(errorMessage(err, 'Cannot apply VU style.'));
      }
    } finally {
      if (alive.current) setStyleBusy(false);
    }
  }

  if (loading && !config) {
    return (
      <Panel>
        <StatusMessage role="status">
          {t('Loading screen settings…')}
        </StatusMessage>
      </Panel>
    );
  }

  const supportsVuStyle = driver.supports('screenVuStyle');
  const supportsLanguage = driver.supports('screenLanguage');
  const selectedStyle = findVuStyle(config?.vuStyleId) ?? VU_STYLES[0];

  return (
    <Panel>
      <h2>{t('Screen')}</h2>
      <Field>
        <span>{t('Current page')}</span>
        <FieldBody>
          <Select
            value={config?.page ?? 0}
            disabled={!config}
            onChange={(e) =>
              queueUpdate(
                {page: Number(e.currentTarget.value) as ScreenPage},
                true,
              )
            }
          >
            {PAGES.map((page) => (
              <option key={page.value} value={page.value}>
                {t(page.label)}
              </option>
            ))}
          </Select>
        </FieldBody>
      </Field>
      <Field>
        <span>{t('Long press duration')}</span>
        <FieldBody>
          <Range
            min={200}
            max={2000}
            step={50}
            value={config?.longPressMs ?? 500}
            disabled={!config}
            onChange={(e) =>
              queueUpdate({longPressMs: e.currentTarget.valueAsNumber})
            }
          />
          <output>{config?.longPressMs ?? 500} ms</output>
        </FieldBody>
      </Field>
      <Field>
        <span>{t('Heat half-life')}</span>
        <FieldBody>
          <Range
            min={100}
            max={2000}
            step={50}
            value={config?.heatHalfLifeMs ?? 400}
            disabled={!config}
            onChange={(e) =>
              queueUpdate({heatHalfLifeMs: e.currentTarget.valueAsNumber})
            }
          />
          <output>{config?.heatHalfLifeMs ?? 400} ms</output>
        </FieldBody>
      </Field>
      <Field>
        <span>{t('WPM window')}</span>
        <FieldBody>
          <Range
            min={1}
            max={10}
            step={1}
            value={config?.wpmWindowS ?? 5}
            disabled={!config}
            onChange={(e) =>
              queueUpdate({wpmWindowS: e.currentTarget.valueAsNumber})
            }
          />
          <output>{config?.wpmWindowS ?? 5} s</output>
        </FieldBody>
      </Field>
      <Hint>
        {t(
          'Long press either screen key to switch pages. Changes are saved to the keyboard.',
        )}
      </Hint>
      {supportsLanguage && (
        <>
          <Field>
            <span>{t('OLED language')}</span>
            <FieldBody>
              <Select
                value={config?.language ?? 0}
                disabled={!config}
                onChange={(e) =>
                  queueUpdate(
                    {
                      language: Number(e.currentTarget.value) as ScreenLanguage,
                    },
                    true,
                  )
                }
              >
                {LANGUAGES.map((language) => (
                  <option key={language.value} value={language.value}>
                    {language.label}
                  </option>
                ))}
              </Select>
            </FieldBody>
          </Field>
          <Hint>
            {t('Sets the language for all OLED pages and status messages.')}
          </Hint>
        </>
      )}
      {supportsVuStyle && (
        <>
          <Field>
            <span>{t('VU style')}</span>
            <FieldBody>
              <Select
                value={selectedStyle.id}
                disabled={!config || styleBusy}
                onChange={(e) => applyVuStyle(Number(e.currentTarget.value))}
              >
                {VU_STYLES.map((style) => (
                  <option key={style.id} value={style.id}>
                    {t(style.name)}
                  </option>
                ))}
              </Select>
            </FieldBody>
          </Field>
          <Hint>{t(selectedStyle.description)}</Hint>
          {styleBusy && (
            <StatusMessage role="status">
              {t('Applying VU style…')}
            </StatusMessage>
          )}
          {styleError && (
            <ErrorMessage role="alert">{t(styleError)}</ErrorMessage>
          )}
        </>
      )}
      {error && <ErrorMessage role="alert">{t(error)}</ErrorMessage>}
    </Panel>
  );
}
