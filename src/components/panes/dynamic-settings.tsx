import {useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import type {
  DynamicDriver,
  ScreenConfig,
  ScreenConfigUpdate,
  ScreenLanguage,
} from 'src/utils/zmkx';
import {SCREEN_LIMITS} from 'src/utils/zmkx-protocol';
import {useWriteQueue} from 'src/utils/write-queue';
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
  const updates = useWriteQueue<ScreenConfigUpdate, ScreenConfig>({
    send: (update) => driver.screen.setConfig(update),
    merge: (pending, next) => ({...(pending ?? {}), ...next}),
    isEmpty: (update) => Object.keys(update).length === 0,
    isActive: () => alive.current && !signal.aborted,
    onQueue: (update) => {
      setConfig((previous) => (previous ? {...previous, ...update} : previous));
      setError('');
    },
    onSuccess: (updated) => {
      setConfig(updated);
      setError('');
    },
    onError: (err) => {
      setError(errorMessage(err, 'Cannot update screen settings.'));
    },
  });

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
      updates.invalidate();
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
                value={config?.language ?? LANGUAGES[0].value}
                disabled={!config}
                onChange={(e) =>
                  updates.queue(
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
            min={SCREEN_LIMITS.longPressMs.min}
            max={SCREEN_LIMITS.longPressMs.max}
            step={SCREEN_LIMITS.longPressMs.step}
            value={config?.longPressMs ?? SCREEN_LIMITS.longPressMs.default}
            disabled={!config}
            onChange={(e) =>
              updates.queue({longPressMs: e.currentTarget.valueAsNumber})
            }
          />
          <output>
            {config?.longPressMs ?? SCREEN_LIMITS.longPressMs.default} ms
          </output>
        </FieldBody>
      </Field>
      <Hint>{t('Changes are saved to the keyboard.')}</Hint>
      {error && <ErrorMessage role="alert">{t(error)}</ErrorMessage>}
    </Panel>
  );
}
