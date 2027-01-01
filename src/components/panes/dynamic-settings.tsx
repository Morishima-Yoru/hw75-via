import {useTranslation} from 'react-i18next';
import {
  useScreenConfig,
  type DynamicResourceHost,
} from 'src/utils/dynamic-resource-host';
import {resourceView} from 'src/utils/resource-view';
import {SCREEN_LANGUAGE_METADATA, screenView} from 'src/utils/screen-view';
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

type Props = {
  driver: DynamicDriver;
  host: DynamicResourceHost;
};

export function DynamicSettingsTab({driver, host}: Props) {
  const {t} = useTranslation();
  const {resource, updates} = useScreenConfig(host);
  const view = resourceView(resource);

  if (!driver.supports('screen')) {
    return (
      <Panel>
        <h2>{t('Settings')}</h2>
        <Hint>{t('This device does not support screen settings.')}</Hint>
      </Panel>
    );
  }

  if (view.phase !== 'ready') {
    return (
      <Panel>
        <h2>{t('Settings')}</h2>
        {view.phase === 'loading' && (
          <StatusMessage role="status">
            {t('Loading screen settings…')}
          </StatusMessage>
        )}
        {view.phase === 'failed' && (
          <ErrorMessage role="alert">{t(view.error)}</ErrorMessage>
        )}
      </Panel>
    );
  }

  const config = view.value;
  const supportsLanguage = driver.supports('screenLanguage');
  const {language, longPressMs} = screenView(config);

  return (
    <Panel>
      <h2>{t('Settings')}</h2>
      {supportsLanguage && (
        <>
          <Field>
            <span>{t('OLED language')}</span>
            <FieldBody>
              <Select
                value={language}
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
                {SCREEN_LANGUAGE_METADATA.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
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
            value={longPressMs}
            disabled={!config}
            onChange={(e) =>
              updates.queue({longPressMs: e.currentTarget.valueAsNumber})
            }
          />
          <output>{longPressMs} ms</output>
        </FieldBody>
      </Field>
      <Hint>{t('Changes are saved to the keyboard.')}</Hint>
      {view.error && (
        <ErrorMessage role="alert">{t(view.error)}</ErrorMessage>
      )}
    </Panel>
  );
}
