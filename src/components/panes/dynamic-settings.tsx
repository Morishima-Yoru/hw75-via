import {useTranslation} from 'react-i18next';
import {dynamicCapabilities} from 'src/utils/dynamic-capabilities';
import {
  useScreenConfig,
  type DynamicResourceHost,
} from 'src/utils/dynamic-resource-host';
import {resourceView} from 'src/utils/resource-view';
import {SCREEN_LANGUAGE_METADATA, screenView} from 'src/utils/screen-view';
import type {DynamicDriver, ScreenLanguage} from 'src/utils/zmkx';
import {SCREEN_LIMITS} from 'src/utils/zmkx-protocol';
import {AccentRange} from '../inputs/accent-range';
import {AccentSelect} from '../inputs/accent-select';
import {
  DynamicResourcePhase,
  Field,
  GroupHeading,
} from './dynamic-fields-ui';
import {ErrorMessage} from './dynamic-ui';

type Props = {
  driver: DynamicDriver;
  host: DynamicResourceHost;
};

export function DynamicSettingsFields({driver, host}: Props) {
  const {t} = useTranslation();
  const caps = dynamicCapabilities(driver);
  const {resource, updates} = useScreenConfig(host);
  const view = resourceView(resource);

  if (view.phase !== 'ready') {
    return (
      <DynamicResourcePhase
        heading="OLED"
        loadingLabel="Loading screen settings…"
        view={view}
      />
    );
  }

  const config = view.value;
  const supportsLanguage = caps.screenLanguage;
  const {language, longPressMs} = screenView(config);
  const languageOptions = SCREEN_LANGUAGE_METADATA.map((option) => ({
    value: option.value,
    label: option.label,
  }));

  return (
    <>
      <GroupHeading>{t('OLED')}</GroupHeading>
      {supportsLanguage && (
        <Field label={t('Language')}>
          <AccentSelect
            options={languageOptions}
            value={
              languageOptions.find((option) => option.value === language) ??
              null
            }
            onChange={(option: any) => {
              if (option) {
                updates.queue(
                  {
                    language: Number(option.value) as ScreenLanguage,
                  },
                  true,
                );
              }
            }}
          />
        </Field>
      )}
      <Field label={t('Long Press (ms)')}>
        <AccentRange
          min={SCREEN_LIMITS.longPressMs.min}
          max={SCREEN_LIMITS.longPressMs.max}
          step={SCREEN_LIMITS.longPressMs.step}
          value={longPressMs}
          onChange={(longPressMs) => updates.queue({longPressMs})}
        />
      </Field>
      {view.error && <ErrorMessage role="alert">{t(view.error)}</ErrorMessage>}
    </>
  );
}
