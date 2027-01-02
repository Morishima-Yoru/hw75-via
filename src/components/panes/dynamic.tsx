import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  describeDynamicConnection,
  type DynamicStatus,
} from 'src/utils/dynamic-connection';
import {
  useDynamicResourceHost,
  useKnobConfig,
  useRgbData,
  useScreenConfig,
  type DynamicResourceHost,
} from 'src/utils/dynamic-resource-host';
import {
  DYNAMIC_SECTION_KEYS,
  dynamicTabs,
  resolveDynamicTab,
  type DynamicTab,
} from 'src/utils/dynamic-sections';
import {
  createDynamicSession,
  createWebHidPort,
  type DynamicSession,
} from 'src/utils/dynamic-session';
import {
  buildOledModel,
  buildRgbDiagramModel,
} from 'src/utils/dynamic-module-view';
import {loadImage} from 'src/utils/eink-image';
import {
  createEinkJob,
  EINK_DEFAULT_OPTIONS,
  type EinkFrame,
  type EinkJob,
  type EinkJobSnapshot,
} from 'src/utils/eink-job';
import {loadEinkMemory, saveEinkMemory} from 'src/utils/eink-memory';
import {einkRestoreFromState} from 'src/utils/eink-readback';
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

const EMPTY_EINK_SNAPSHOT: EinkJobSnapshot = {
  phase: 'idle',
  source: undefined,
  options: EINK_DEFAULT_OPTIONS,
  frame: undefined,
  progress: undefined,
  ack: undefined,
  error: '',
};
const subscribeEmptyEink = () => () => {};
const getEmptyEinkSnapshot = () => EMPTY_EINK_SNAPSHOT;

export function DynamicPane() {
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
  const host = useDynamicResourceHost(dynamic, signal);

  useEffect(() => {
    void session.autoConnect();
    return session.dispose;
  }, [session]);

  const connectionStatus: DynamicStatus = describeDynamicConnection({
    status,
    available,
    busy,
    hasDriver: dynamic !== undefined,
    hasSignal: signal !== undefined,
    hostReady: host !== undefined,
    productName: state.driver?.device.productName,
    error: state.error,
  });

  return (
    <DynamicWorkspace
      session={session}
      driver={dynamic}
      signal={signal}
      host={host}
      status={connectionStatus}
      activeSection={activeSection}
      onSelectSection={setActiveSection}
    />
  );
}

function useEinkJob(
  driver: DynamicDriver | undefined,
  signal: AbortSignal | undefined,
  beginActivity: (() => () => void) | undefined,
) {
  const jobRef = useRef<{
    driver: DynamicDriver;
    signal: AbortSignal;
    beginActivity: () => () => void;
    job: EinkJob;
  }>();
  if (!driver || !signal || !beginActivity) {
    jobRef.current = undefined;
  } else if (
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
        upload: (bits, onProgress, options) =>
          driver.upload(bits, onProgress, options),
        beginActivity,
        isActive: () => !signal.aborted,
        readback: driver.supports('einkReadback')
          ? async () =>
              einkRestoreFromState(
                await driver.eink.getState(),
                loadEinkMemory(driver.device),
              )
          : undefined,
        memory: {
          load: () => loadEinkMemory(driver.device),
          save: (memento) => saveEinkMemory(driver.device, memento),
        },
      }),
    };
  }
  const job = jobRef.current?.job;
  const pendingDispose = useRef<{
    job: EinkJob;
    timer: ReturnType<typeof setTimeout>;
  }>();
  useEffect(() => {
    if (!job) return;
    job.hydrate();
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

type DynamicWorkspaceProps = {
  session: DynamicSession;
  driver: DynamicDriver | undefined;
  signal: AbortSignal | undefined;
  host: DynamicResourceHost | undefined;
  status: DynamicStatus;
  activeSection: DynamicTab;
  onSelectSection: (section: DynamicTab) => void;
};

function DynamicWorkspace({
  session,
  driver,
  signal,
  host,
  status,
  activeSection,
  onSelectSection,
}: DynamicWorkspaceProps) {
  const {connected} = status;
  const rgb = useRgbData(host);
  const knob = useKnobConfig(host);
  const screen = useScreenConfig(host);
  const [selectedKnobId, setSelectedKnobId] = useState(0);
  const einkJob = useEinkJob(driver, signal, session.beginActivity);
  const einkSnapshot = useSyncExternalStore(
    einkJob ? einkJob.subscribe : subscribeEmptyEink,
    einkJob ? einkJob.getSnapshot : getEmptyEinkSnapshot,
  );
  const previewUrl = useEinkPreviewUrl(einkSnapshot.frame);

  const rgbValue = rgb?.resource.getSnapshot().value;
  const knobValue = knob?.resource.getSnapshot().value;
  const screenValue = screen?.resource.getSnapshot().value;
  const selectedLayerId = knobValue
    ? (resolveKnobSelection(knobValue.prefs, selectedKnobId)?.layerId ??
      selectedKnobId)
    : selectedKnobId;

  const rgbModel = useMemo(
    () =>
      buildRgbDiagramModel({
        connected,
        state: rgbValue?.state,
        indicator: rgbValue?.indicator,
      }),
    [connected, rgbValue?.state, rgbValue?.indicator],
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

  const tabs =
    connected && driver ? dynamicTabs(driver) : DYNAMIC_SECTION_KEYS;
  const activeTab =
    connected && driver
      ? resolveDynamicTab(tabs, activeSection)
      : activeSection;

  let controls: ReactNode = null;
  if (connected && driver && host) {
    switch (activeTab) {
      case 'eink':
        if (einkJob) {
          controls = <DynamicEinkFields job={einkJob} />;
        }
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
  }

  return (
    <DynamicLayout
      sections={tabs}
      activeSection={activeTab}
      status={status}
      onSelectSection={onSelectSection}
      onConnect={() => void session.connect()}
      onDisconnect={() => session.disconnect()}
      controls={controls}
      diagram={
        <DynamicModuleDiagram
          connected={connected}
          section={activeTab}
          oled={oledModel}
          rgb={rgbModel}
          previewUrl={previewUrl}
        />
      }
    />
  );
}
