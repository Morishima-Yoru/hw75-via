import {useEffect, useLayoutEffect, useRef, useSyncExternalStore} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import type {DynamicActivityRelease} from 'src/utils/dynamic-session';
import {createEinkJob, type EinkJob} from 'src/utils/eink-job';
import {loadImage} from 'src/utils/eink-image';
import {HEIGHT, WIDTH} from 'src/utils/hw75-constants';
import type {DynamicDriver} from 'src/utils/zmkx';
import {PrimaryAccentButton} from '../inputs/accent-button';
import {AccentUploadButton} from '../inputs/accent-upload-button';
import {
  Checkbox,
  ErrorMessage,
  Field,
  FieldBody,
  Hint,
  Panel,
  Range,
  StatusMessage,
} from './dynamic-ui';

const EinkGrid = styled.div`
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 28px;
  align-items: center;
  min-width: 0;

  @media (max-width: 660px) {
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
  }
`;

const PreviewCanvas = styled.canvas`
  display: block;
  width: clamp(128px, 26vh, 208px);
  margin: 0 auto 12px;
  background: white;
  border: 10px solid var(--bg_outside-accent);
  border-radius: 8px;
  image-rendering: pixelated;
`;

const Caption = styled.figcaption`
  text-align: center;
  font-size: 13px;
  opacity: 0.8;
`;

const Controls = styled.div`
  display: grid;
  gap: 14px;
  min-width: 0;
`;

const Checks = styled.div`
  display: grid;
  gap: 8px;
  justify-items: start;
`;

const CheckLabel = styled.label`
  display: flex;
  gap: 8px;
  align-items: center;
  font-size: 14px;
`;

const Progress = styled.progress`
  width: 100%;
`;

type Props = {
  driver: DynamicDriver;
  signal: AbortSignal;
  beginActivity: () => DynamicActivityRelease;
};

export function DynamicEinkTab({driver, signal, beginActivity}: Props) {
  const {t} = useTranslation();
  const canvas = useRef<HTMLCanvasElement>(null);
  const jobRef = useRef<{
    driver: DynamicDriver;
    signal: AbortSignal;
    beginActivity: () => DynamicActivityRelease;
    job: EinkJob;
  }>();
  if (
    !jobRef.current ||
    jobRef.current.driver !== driver ||
    jobRef.current.signal !== signal ||
    jobRef.current.beginActivity !== beginActivity
  ) {
    jobRef.current = {
      driver,
      signal,
      beginActivity,
      job: createEinkJob({
        read: loadImage,
        upload: (bits, onProgress) => driver.upload(bits, onProgress),
        beginActivity,
        isActive: () => !signal.aborted,
      }),
    };
  }
  const job = jobRef.current.job;
  const pendingDispose = useRef<{
    job: EinkJob;
    timer: ReturnType<typeof setTimeout>;
  }>();
  useEffect(() => {
    const pending = pendingDispose.current;
    if (pending?.job === job) {
      clearTimeout(pending.timer);
      pendingDispose.current = undefined;
    }
    return () => {
      // StrictMode remounts effects synchronously; defer so setup can cancel it.
      const timer = setTimeout(() => {
        if (pendingDispose.current?.timer === timer) {
          pendingDispose.current = undefined;
        }
        job.dispose();
      }, 0);
      pendingDispose.current = {job, timer};
    };
  }, [job]);
  const {phase, source, options, frame, progress, ack, error} =
    useSyncExternalStore(job.subscribe, job.getSnapshot);
  const reading = phase === 'reading';
  const uploading = phase === 'uploading';

  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (frame) {
      ctx?.putImageData(new ImageData(frame.pixels, WIDTH, HEIGHT), 0, 0);
    } else {
      ctx?.clearRect(0, 0, WIDTH, HEIGHT);
    }
  }, [frame]);

  function choose([file]: File[]) {
    void job.chooseFile(file);
  }

  function upload() {
    void job.upload();
  }

  return (
    <Panel>
      <h2>{t('E-Ink')}</h2>
      <Hint>
        {t(
          'Images stay local. The full image is fitted and centered without cropping.',
        )}
      </Hint>
      <EinkGrid>
        <figure style={{margin: 0}}>
          <PreviewCanvas
            ref={canvas}
            width={WIDTH}
            height={HEIGHT}
            aria-label={t('Monochrome preview')}
          />
          <Caption>
            {t('Monochrome preview')} · {WIDTH} × {HEIGHT}
          </Caption>
        </figure>
        <Controls>
          <div>
            <AccentUploadButton
              accept="image/png,image/jpeg,.png,.jpg,.jpeg"
              disabled={reading || uploading}
              onLoad={choose}
            >
              {t('Choose PNG or JPG')}
            </AccentUploadButton>{' '}
            <span>{reading ? t('Reading image…') : source?.name}</span>
          </div>
          <Field>
            <span>{t('Threshold')}</span>
            <FieldBody>
              <Range
                min={0}
                max={255}
                value={options.threshold}
                disabled={!source || uploading}
                onChange={(e) =>
                  job.setOptions({threshold: e.currentTarget.valueAsNumber})
                }
              />
              <output>{options.threshold}</output>
            </FieldBody>
          </Field>
          <Checks>
            <CheckLabel>
              <Checkbox
                checked={options.invert}
                disabled={!source || uploading}
                onChange={(e) =>
                  job.setOptions({invert: e.currentTarget.checked})
                }
              />
              {t('Invert black and white')}
            </CheckLabel>
            <CheckLabel>
              <Checkbox
                checked={options.dither}
                disabled={!source || uploading}
                onChange={(e) =>
                  job.setOptions({dither: e.currentTarget.checked})
                }
              />
              {t('Dither')}
            </CheckLabel>
          </Checks>
          <div>
            <PrimaryAccentButton
              disabled={!frame || reading || uploading}
              onClick={upload}
            >
              {t('Upload image')}
            </PrimaryAccentButton>
          </div>
          {uploading && (
            <Progress
              value={progress}
              max={100}
              aria-label={t('Upload image')}
            />
          )}
          <StatusMessage role="status">
            {uploading &&
              (progress === 100
                ? t('Waiting for image ID…')
                : t('Sending image: {{percent}}%', {percent: progress}))}
            {ack !== undefined &&
              t(
                'Device acknowledged image ID {{id}}. Check the panel to confirm refresh.',
                {id: ack},
              )}
          </StatusMessage>
          {error && <ErrorMessage role="alert">{t(error)}</ErrorMessage>}
        </Controls>
      </EinkGrid>
    </Panel>
  );
}
