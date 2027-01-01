import {useLayoutEffect, useMemo, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import {
  useDynamicOperation,
  useDynamicResource,
} from 'src/utils/dynamic-resource';
import type {DynamicActivityRelease} from 'src/utils/dynamic-session';
import {DynamicFailure} from 'src/utils/dynamic-failure';
import {loadImage, monochrome} from 'src/utils/eink-image';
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
  const resource = useDynamicResource<{
    name: string;
    pixels: Uint8ClampedArray;
  }>({
    signal,
    deps: [driver, signal],
    initialLoading: false,
  });
  const readOperation = useDynamicOperation(resource, {
    errorMessage: 'Cannot read this image. Choose a valid PNG or JPG.',
  });
  const uploadOperation = useDynamicOperation(resource, {
    errorMessage: 'Cannot upload image.',
  });
  const [threshold, setThreshold] = useState(128);
  const [invert, setInvert] = useState(false);
  const [dither, setDither] = useState(false);
  const [progress, setProgress] = useState<number>();
  const [ack, setAck] = useState<number>();
  const {value: source, error} = resource;
  const reading = readOperation.busy;
  const uploading = uploadOperation.busy;
  const preview = useMemo(
    () => source && monochrome(source.pixels, threshold, invert, dither),
    [source, threshold, invert, dither],
  );

  useLayoutEffect(() => {
    setAck(undefined);
    const ctx = canvas.current?.getContext('2d');
    if (preview) {
      ctx?.putImageData(new ImageData(preview.pixels, WIDTH, HEIGHT), 0, 0);
    } else {
      ctx?.clearRect(0, 0, WIDTH, HEIGHT);
    }
  }, [preview]);

  async function choose([file]: File[]) {
    if (readOperation.busy || !resource.isActive()) return;
    resource.setValue(() => undefined);
    await readOperation.run(async () => {
      try {
        return {name: file.name, pixels: await loadImage(file)};
      } catch {
        throw new DynamicFailure(
          'invalidReply',
          'Cannot read this image. Choose a valid PNG or JPG.',
        );
      }
    });
  }

  async function upload() {
    if (!preview || uploadOperation.busy || !resource.isActive()) return;
    setAck(undefined);
    const release = beginActivity();
    setProgress(0);
    try {
      const id = await uploadOperation.run(
        () =>
          driver.upload(preview.bits, (percent) => {
            if (resource.isActive()) setProgress(percent);
          }),
        {apply: (value) => value},
      );
      if (id !== undefined) {
        setAck(id);
        setProgress(undefined);
      } else if (resource.isActive()) {
        setProgress(undefined);
      }
    } finally {
      release();
    }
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
                value={threshold}
                disabled={!source || uploading}
                onChange={(e) => setThreshold(e.currentTarget.valueAsNumber)}
              />
              <output>{threshold}</output>
            </FieldBody>
          </Field>
          <Checks>
            <CheckLabel>
              <Checkbox
                checked={invert}
                disabled={!source || uploading}
                onChange={(e) => setInvert(e.currentTarget.checked)}
              />
              {t('Invert black and white')}
            </CheckLabel>
            <CheckLabel>
              <Checkbox
                checked={dither}
                disabled={!source || uploading}
                onChange={(e) => setDither(e.currentTarget.checked)}
              />
              {t('Dither')}
            </CheckLabel>
          </Checks>
          <div>
            <PrimaryAccentButton
              disabled={!preview || reading || uploading}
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
