import {useTranslation} from 'react-i18next';
import {
  useScreenConfig,
  type DynamicResourceHost,
} from 'src/utils/dynamic-resource-host';
import type {DynamicDriver, ScreenLanguage} from 'src/utils/zmkx';
import {SCREEN_LIMITS} from 'src/utils/zmkx-protocol';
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
  host: DynamicResourceHost;
};

export function DynamicSettingsTab({driver, host}: Props) {
  const {t} = useTranslation();
  const {resource, updates} = useScreenConfig(host);
  const {value: config, loading, error} = resource;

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
