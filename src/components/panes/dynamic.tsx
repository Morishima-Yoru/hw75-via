import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {useTranslation} from 'react-i18next';
import {
  useDynamicResourceHost,
  useKnobConfig,
  useRgbData,
  useScreenConfig,
  type DynamicResourceHost,
} from 'src/utils/dynamic-resource-host';
import {
  createDynamicSession,
  createWebHidPort,
  dynamicTabs,
  resolveDynamicTab,
  type DynamicSession,
  type DynamicTab,
} from 'src/utils/dynamic-session';
import {
  buildOledModel,
  buildRgbDiagramModel,
  type OledModel,
} from 'src/utils/dynamic-module-view';
import {loadImage} from 'src/utils/eink-image';
import {
  createEinkJob,
  type EinkFrame,
  type EinkJob,
} from 'src/utils/eink-job';
import {loadEinkMemory} from 'src/utils/eink-memory';
import {HEIGHT, WIDTH} from 'src/utils/hw75-constants';
import {resolveKnobSelection} from 'src/utils/knob-picker';
import type {DynamicDriver} from 'src/utils/zmkx';
import {DynamicDeviceFields} from './dynamic-device';
import {DynamicEinkFields} from './dynamic-eink';
import {DynamicKnobFields} from './dynamic-knob';
import {DynamicLayout} from './dynamic-layout';
import {DynamicModuleDiagram} from './dynamic-module-diagram';
import {DynamicRgbFields} from './dynamic-rgb';
import {DynamicScreenFields} from './dynamic-screen';
import {DynamicSettingsFields} from './dynamic-settings';

const ALL_SECTIONS: readonly DynamicTab[] = [
  'eink',
  'rgb',
  'knob',
  'screen',
  'settings',
  'device',
];

const OFFLINE_OLED: OledModel = {page: 0, slots: []};
const OFFLINE_RGB = buildRgbDiagramModel({connected: false});

export function DynamicPane() {
  const {t} = useTranslation();
  const [session] = useState(() =>
    createDynamicSession(createWebHidPort(navigator.hid)),
  );
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const [activeSection, setActiveSection] = useState<DynamicTab>('device');
  const {status, available, busy} = state;
  const dynamic = status === 'connected' ? state.driver : undefined;
  const signal =
    status === 'connecting' || status === 'connected'
      ? state.signal
      : undefined;
  const activeSession = signal !== undefined;
  const error = status === 'error' ? state.error : undefined;
  const host = useDynamicResourceHost(dynamic, signal);

  useEffect(() => {
    void session.autoConnect();
    return session.dispose;
  }, [session]);

  if (dynamic && signal && host) {
    return (
      <ConnectedView
        session={session}
        driver={dynamic}
        signal={signal}
        host={host}
        busy={busy}
        available={available}
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        statusText={`${t('Connected')} · ${dynamic.device.productName ?? 'HW-75 Dynamic'}`}
      />
    );
  }

  let statusText = t(
    'Select HW-75 Dynamic in normal USB mode. No VIA keyboard is needed.',
  );
  if (!available) {
    statusText = t('WebHID requires Chrome or Edge on localhost or HTTPS.');
  } else if (status === 'connecting') {
    statusText = t('Checking Dynamic module…');
  } else if (status === 'error') {
    statusText = t('Disconnected');
  }

  return (
    <DynamicLayout
      sections={ALL_SECTIONS}
      activeSection={activeSection}
      connected={false}
      activeSession={activeSession}
      statusText={statusText}
      busy={busy}
      available={available}
      error={error}
      onSelectSection={setActiveSection}
      onConnect={() => void session.connect()}
      onDisconnect={() => session.disconnect()}
      controls={null}
      diagram={
        <DynamicModuleDiagram
          connected={false}
          section="device"
          oled={OFFLINE_OLED}
          rgb={OFFLINE_RGB}
          previewUrl={undefined}
        />
      }
    />
  );
}

function useEinkJob(
  driver: DynamicDriver,
  signal: AbortSignal,
  beginActivity: () => () => void,
) {
  const jobRef = useRef<{
    driver: DynamicDriver;
    signal: AbortSignal;
    beginActivity: () => () => void;
    job: EinkJob;
  }>();
  if (
    !jobRef.current ||
    jobRef.current.driver !== driver ||
    jobRef.current.signal !== signal ||
    jobRef.current.beginActivity !== beginActivity
  ) {
    const memory = loadEinkMemory(driver.device);
    jobRef.current = {
      driver,
      signal,
      beginActivity,
      job: createEinkJob({
        read: loadImage,
        upload: (bits, onProgress) => driver.upload(bits, onProgress),
        beginActivity,
        isActive: () => !signal.aborted,
        restore: memory
          ? {
              source: memory.source,
              options: memory.options,
              ack: memory.source ? memory.ack : undefined,
            }
          : undefined,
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
      const timer = setTimeout(() => {
        if (pendingDispose.current?.timer === timer) {
          pendingDispose.current = undefined;
        }
        job.dispose();
      }, 0);
      pendingDispose.current = {job, timer};
    };
  }, [job]);
  return job;
}

function useEinkPreviewUrl(frame: EinkFrame | undefined) {
  return useMemo(() => {
    if (!frame) return undefined;
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const context = canvas.getContext('2d');
    if (!context) return undefined;
    context.putImageData(new ImageData(frame.pixels, WIDTH, HEIGHT), 0, 0);
    return canvas.toDataURL('image/png');
  }, [frame]);
}

type ConnectedViewProps = {
  session: DynamicSession;
  driver: DynamicDriver;
  signal: AbortSignal;
  host: DynamicResourceHost;
  busy: boolean;
  available: boolean;
  activeSection: DynamicTab;
  onSelectSection: (section: DynamicTab) => void;
  statusText: string;
};

function ConnectedView({
  session,
  driver,
  signal,
  host,
  busy,
  available,
  activeSection,
  onSelectSection,
  statusText,
}: ConnectedViewProps) {
  const rgb = useRgbData(host);
  const knob = useKnobConfig(host);
  const screen = useScreenConfig(host);
  const [selectedKnobId, setSelectedKnobId] = useState(0);
  const einkJob = useEinkJob(driver, signal, session.beginActivity);
  const einkSnapshot = useSyncExternalStore(
    einkJob.subscribe,
    einkJob.getSnapshot,
  );
  const previewUrl = useEinkPreviewUrl(einkSnapshot.frame);

  const rgbValue = rgb.resource.getSnapshot().value;
  const knobValue = knob.resource.getSnapshot().value;
  const screenValue = screen.resource.getSnapshot().value;
  const selectedLayerId = knobValue
    ? (resolveKnobSelection(knobValue.prefs, selectedKnobId)?.layerId ??
      selectedKnobId)
    : selectedKnobId;

  const rgbModel = useMemo(
    () =>
      buildRgbDiagramModel({
        connected: true,
        state: rgbValue?.state,
        indicator: rgbValue?.indicator,
      }),
    [rgbValue?.state, rgbValue?.indicator],
  );
  const oledModel = useMemo(
    () =>
      buildOledModel({
        screen: screenValue,
        knob: knobValue,
        selectedLayerId,
      }),
    [screenValue, knobValue, selectedLayerId],
  );

  const tabs = dynamicTabs(driver);
  const activeTab = resolveDynamicTab(tabs, activeSection);

  let controls: ReactNode;
  switch (activeTab) {
    case 'eink':
      controls = <DynamicEinkFields driver={driver} job={einkJob} />;
      break;
    case 'rgb':
      controls = <DynamicRgbFields driver={driver} host={host} />;
      break;
    case 'knob':
      controls = (
        <DynamicKnobFields
          driver={driver}
          host={host}
          selectedLayerId={selectedLayerId}
          onSelectLayer={setSelectedKnobId}
        />
      );
      break;
    case 'screen':
      controls = <DynamicScreenFields driver={driver} host={host} />;
      break;
    case 'settings':
      controls = <DynamicSettingsFields driver={driver} host={host} />;
      break;
    case 'device':
      controls = <DynamicDeviceFields driver={driver} />;
      break;
  }

  return (
    <DynamicLayout
      sections={tabs}
      activeSection={activeTab}
      connected
      activeSession
      statusText={statusText}
      busy={busy}
      available={available}
      onSelectSection={onSelectSection}
      onConnect={() => void session.connect()}
      onDisconnect={() => session.disconnect()}
      controls={controls}
      diagram={
        <DynamicModuleDiagram
          connected
          section={activeTab}
          oled={oledModel}
          rgb={rgbModel}
          previewUrl={previewUrl}
        />
      }
    />
  );
}
