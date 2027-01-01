import {useEffect, useRef, useSyncExternalStore} from 'react';
import {useTranslation} from 'react-i18next';
import type {EinkJob} from 'src/utils/eink-job';
import {saveEinkMemory} from 'src/utils/eink-memory';
import type {DynamicDriver} from 'src/utils/zmkx';
import {PrimaryAccentButton} from '../inputs/accent-button';
import {AccentRange} from '../inputs/accent-range';
import {AccentSlider} from '../inputs/accent-slider';
import {AccentUploadButton} from '../inputs/accent-upload-button';
import {
  Field,
  FieldDetail,
  FieldLabel,
  FieldRow,
  FileName,
  GroupHeading,
  HintText,
  SourceDetail,
} from './dynamic-fields-ui';
import {ErrorMessage} from './dynamic-ui';

type Props = {
  driver: DynamicDriver;
  job: EinkJob;
};

export function DynamicEinkFields({driver, job}: Props) {
  const {t} = useTranslation();
  const snapshot = useSyncExternalStore(job.subscribe, job.getSnapshot);
  const {phase, source, options, frame, progress, ack, error} = snapshot;
  const reading = phase === 'reading';
  const uploading = phase === 'uploading';
  const latest = useRef(snapshot);
  latest.current = snapshot;

  useEffect(() => {
    if (phase !== 'ready' || !source) return;
    const timer = window.setTimeout(() => {
      saveEinkMemory(driver.device, {
        source,
        options,
        ack,
      });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [driver.device, phase, source, options, ack]);

  useEffect(
    () => () => {
      const current = latest.current;
      if (current.source) {
        saveEinkMemory(driver.device, {
          source: current.source,
          options: current.options,
          ack: current.ack,
        });
      }
    },
    [driver.device],
  );

  return (
    <>
      <GroupHeading>{t('Image')}</GroupHeading>
      <FieldRow>
        <FieldLabel>{t('Source')}</FieldLabel>
        <SourceDetail>
          <FileName title={source?.name}>
            {reading
              ? t('Reading image…')
              : (source?.name ?? t('No image selected'))}
          </FileName>
          <AccentUploadButton
            accept="image/png,image/jpeg,.png,.jpg,.jpeg"
            disabled={reading || uploading}
            onLoad={([file]) => {
              if (file) void job.chooseFile(file);
            }}
          >
            {t('Choose Image')}
          </AccentUploadButton>
        </SourceDetail>
      </FieldRow>
      <Field label={t('Threshold')}>
        <AccentRange
          min={0}
          max={255}
          step={1}
          value={options.threshold}
          disabled={!source || uploading}
          onChange={(threshold) => job.setOptions({threshold})}
        />
      </Field>
      <Field label={t('Invert')}>
        <AccentSlider
          isChecked={options.invert}
          disabled={!source || uploading}
          onChange={(invert) => job.setOptions({invert})}
        />
      </Field>
      <Field label={t('Dither')}>
        <AccentSlider
          isChecked={options.dither}
          disabled={!source || uploading}
          onChange={(dither) => job.setOptions({dither})}
        />
      </Field>
      <GroupHeading>{t('Display')}</GroupHeading>
      <FieldRow>
        <FieldLabel>{t('Transfer')}</FieldLabel>
        <FieldDetail>
          <PrimaryAccentButton
            disabled={!frame || reading || uploading}
            onClick={() => void job.upload()}
          >
            {uploading ? t('Uploading…') : t('Upload Image')}
          </PrimaryAccentButton>
        </FieldDetail>
      </FieldRow>
      {(uploading || ack !== undefined) && (
        <HintText>
          {uploading
            ? `${t('Uploading image to the E-Ink panel…')} ${progress ?? 0}%`
            : t('Uploaded')}
        </HintText>
      )}
      {error && <ErrorMessage role="alert">{t(error)}</ErrorMessage>}
    </>
  );
}
