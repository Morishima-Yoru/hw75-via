import {useLayoutEffect, useMemo, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import {HEIGHT, loadImage, monochrome, WIDTH} from 'src/utils/eink-image';
import {connectDynamic, DynamicDriver} from 'src/utils/zmkx';
import {AccentButton, PrimaryAccentButton} from '../inputs/accent-button';
import {AccentUploadButton} from '../inputs/accent-upload-button';
import {CenterPane} from './pane';

const Workspace = styled.main`
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 36px;
  align-items: center;
  max-width: 760px;
  margin: auto;
  padding: clamp(20px, 6vh, 72px) 24px;
  color: var(--color_label-highlighted);
  accent-color: var(--color_accent);
  overflow-wrap: anywhere;
  line-height: 1.45;

  figure {
    margin: 0;
    text-align: center;
  }
  canvas {
    display: block;
    width: clamp(128px, 28vh, 216px);
    margin: 0 auto 16px;
    background: white;
    border: 10px solid var(--bg_control);
    border-radius: 8px;
    image-rendering: pixelated;
  }
  section {
    display: grid;
    gap: 16px;
    min-width: 0;
  }
  h1,
  p {
    margin: 0;
  }
  p {
    font-size: 16px;
  }
  label,
  section > div {
    display: flex;
    gap: 12px;
    align-items: center;
    flex-wrap: wrap;
  }
  input[type='range'] {
    flex: 1;
  }
  output {
    min-width: 3ch;
    font-variant-numeric: tabular-nums;
  }
  progress {
    width: 100%;
  }
  hr {
    width: 100%;
    border: none;
    border-top: 1px solid var(--border_color_cell);
  }
  [role='alert'] {
    color: var(--color_error, #d15e5e);
  }
  :focus-visible {
    outline: 2px solid var(--color_accent);
    outline-offset: 3px;
  }
  @media (max-width: 660px) {
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
    canvas {
      width: 128px;
    }
  }
`;

type Connection = {
  session: AbortController;
  dynamic?: DynamicDriver;
};

export function DynamicEink() {
  const {t} = useTranslation();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [source, setSource] = useState<{
    name: string;
    pixels: Uint8ClampedArray;
  }>();
  const [reading, setReading] = useState(false);
  const [threshold, setThreshold] = useState(128);
  const [invert, setInvert] = useState(false);
  const [connection, setConnection] = useState<Connection>();
  const [progress, setProgress] = useState<number>();
  const [ack, setAck] = useState<number>();
  const [error, setError] = useState('');
  const {session, dynamic} = connection ?? {};
  const uploading = progress !== undefined;
  const preview = useMemo(
    () => source && monochrome(source.pixels, threshold, invert),
    [source, threshold, invert],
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

  useLayoutEffect(() => () => session?.abort(), [session]);

  async function choose([file]: File[]) {
    setSource(undefined);
    setReading(true);
    setError('');
    try {
      setSource({name: file.name, pixels: await loadImage(file)});
    } catch {
      setError('Cannot read this image. Choose a valid PNG or JPG.');
    } finally {
      setReading(false);
    }
  }

  async function connect() {
    const controller = new AbortController();
    setError('');
    setConnection({session: controller});
    controller.signal.addEventListener(
      'abort',
      () => {
        setConnection(undefined);
        setProgress(undefined);
        setAck(undefined);
        const reason = controller.signal.reason;
        if (reason.name !== 'AbortError') {
          setError(
            reason.name === 'Error'
              ? reason.message
              : 'WebHID failed. Check permission and reconnect the module.',
          );
        }
      },
      {once: true},
    );
    try {
      const device = await connectDynamic(navigator.hid, controller);
      if (!device.supports('eink')) {
        throw new Error('Firmware did not report E-Ink support.');
      }
      if (!controller.signal.aborted)
        setConnection({session: controller, dynamic: device});
    } catch (error) {
      controller.abort(error);
    }
  }

  async function upload() {
    if (!session || !dynamic || !preview || uploading) return;
    setError('');
    setAck(undefined);
    setProgress(0);
    try {
      const id = await dynamic.upload(preview.bits, setProgress);
      if (!session.signal.aborted) {
        setAck(id);
        setProgress(undefined);
      }
    } catch (error) {
      session.abort(error);
    }
  }

  return (
    <CenterPane>
      <Workspace>
        <figure>
          <canvas
            ref={canvas}
            width={WIDTH}
            height={HEIGHT}
            aria-label={t('Monochrome preview')}
          />
          <figcaption>
            {t('Monochrome preview')} · {WIDTH} × {HEIGHT}
          </figcaption>
        </figure>
        <section>
          <h1>HW-75 {t('Dynamic E-Ink')}</h1>
          <p>
            {t(
              'Images stay local. The full image is fitted and centered without cropping.',
            )}
          </p>
          <div>
            <AccentUploadButton
              accept="image/png,image/jpeg,.png,.jpg,.jpeg"
              disabled={reading || uploading}
              onLoad={choose}
            >
              {t('Choose PNG or JPG')}
            </AccentUploadButton>
            <span>{reading ? t('Reading image…') : source?.name}</span>
          </div>
          <label>
            {t('Threshold')}
            <input
              type="range"
              min={0}
              max={255}
              value={threshold}
              disabled={!source || uploading}
              onChange={(e) => setThreshold(e.currentTarget.valueAsNumber)}
            />
            <output>{threshold}</output>
          </label>
          <label>
            <input
              type="checkbox"
              checked={invert}
              disabled={!source || uploading}
              onChange={(e) => setInvert(e.currentTarget.checked)}
            />
            {t('Invert black and white')}
          </label>
          <hr />
          <p role="status">
            {!navigator.hid ? (
              t('WebHID requires Chrome or Edge on localhost or HTTPS.')
            ) : dynamic ? (
              <>
                App {dynamic.version.app} · ZMK {dynamic.version.zmk} · Zephyr{' '}
                {dynamic.version.zephyr}
              </>
            ) : session ? (
              t('Checking E-Ink support…')
            ) : (
              t(
                'Select HW-75 Dynamic in normal USB mode. No VIA keyboard is needed.',
              )
            )}
          </p>
          <div>
            {session ? (
              <AccentButton
                onClick={() =>
                  session.abort(
                    uploading
                      ? new Error(
                          'Transfer stopped. Unplug and reconnect the module before retrying.',
                        )
                      : undefined,
                  )
                }
              >
                {uploading
                  ? t('Stop and disconnect')
                  : dynamic
                    ? t('Disconnect')
                    : t('Cancel')}
              </AccentButton>
            ) : (
              <AccentButton disabled={!navigator.hid} onClick={connect}>
                {t('Connect Dynamic')}
              </AccentButton>
            )}
            <PrimaryAccentButton
              disabled={!dynamic || !preview || uploading}
              onClick={upload}
            >
              {t('Upload image')}
            </PrimaryAccentButton>
          </div>
          {uploading && (
            <progress
              value={progress}
              max={100}
              aria-label={t('Upload image')}
            />
          )}
          <p role="status">
            {uploading &&
              (progress === 100
                ? t('Waiting for image ID…')
                : t('Sending image: {{percent}}%', {percent: progress}))}
            {ack !== undefined &&
              t(
                'Device acknowledged image ID {{id}}. Check the panel to confirm refresh.',
                {id: ack},
              )}
          </p>
          {error && <p role="alert">{t(error)}</p>}
        </section>
      </Workspace>
    </CenterPane>
  );
}
