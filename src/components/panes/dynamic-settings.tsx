import {useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import type {
  DynamicDriver,
  ScreenConfig,
  ScreenConfigUpdate,
  ScreenLanguage,
} from 'src/utils/zmkx';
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

export function DynamicSettingsTab({driver, signal}: Props) {
  const {t} = useTranslation();
  const [config, setConfig] = useState<ScreenConfig>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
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
    if (!driver.supports('screen')) {
      setConfig(undefined);
      setLoading(false);
      setError('');
    } else {
      setLoading(true);
      setError('');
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
    }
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

  if (!driver.supports('screen')) {
    return (
      <Panel>
        <h2>{t('Settings')}</h2>
        <Hint>{t('This device does not support screen settings.')}</Hint>
      </Panel>
    );
  }

  if (loading && !config) {
    return (
      <Panel>
        <h2>{t('Settings')}</h2>
        <StatusMessage role="status">
          {t('Loading screen settings…')}
        </StatusMessage>
      </Panel>
    );
  }

  const supportsLanguage = driver.supports('screenLanguage');

  return (
    <Panel>
      <h2>{t('Settings')}</h2>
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
      <Hint>{t('Changes are saved to the keyboard.')}</Hint>
      {error && <ErrorMessage role="alert">{t(error)}</ErrorMessage>}
    </Panel>
  );
}
