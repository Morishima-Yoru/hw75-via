import {useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {
  connectDynamic,
  connectGrantedDynamic,
  DynamicDriver,
} from 'src/utils/zmkx';
import {AccentButton} from '../inputs/accent-button';
import {CenterPane} from './pane';
import {DynamicDemoTab} from './dynamic-demo';
import {DynamicDeviceTab} from './dynamic-device';
import {DynamicEinkTab} from './dynamic-eink';
import {DynamicKnobTab} from './dynamic-knob';
import {DynamicRgbTab} from './dynamic-rgb';
import {DynamicScreenTab} from './dynamic-screen';
import {DynamicSettingsTab} from './dynamic-settings';
import {
  Actions,
  DynamicContent,
  ErrorMessage,
  Header,
  HeaderText,
  Hint,
  Status,
  TabButton,
  Tabs,
} from './dynamic-ui';

type Connection = {
  session: AbortController;
  dynamic?: DynamicDriver;
};

export function DynamicPane() {
  const {t} = useTranslation();
  const [connection, setConnection] = useState<Connection>();
  const [tab, setTab] = useState('eink');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const {session, dynamic} = connection ?? {};
  const autoConnectStarted = useRef(false);

  useEffect(() => () => session?.abort(), [session]);

  const available: string[] = [];
  if (dynamic) {
    if (dynamic.supports('eink')) available.push('eink');
    if (dynamic.supports('rgb')) available.push('rgb');
    if (dynamic.supports('knob')) available.push('knob', 'demo');
    if (dynamic.supports('screen')) available.push('screen', 'settings');
    available.push('device');
  }
  const activeTab = available.includes(tab) ? tab : (available[0] ?? 'device');

  async function connect(granted = false) {
    const controller = new AbortController();
    setError('');
    setUploading(false);
    setConnection({session: controller});
    controller.signal.addEventListener(
      'abort',
      () => {
        setConnection(undefined);
        setUploading(false);
        const reason = controller.signal.reason;
        if (reason?.name !== 'AbortError') {
          setError(
            reason?.name === 'Error'
              ? reason.message
              : reason?.name === 'NotFoundError'
                ? 'No device selected.'
                : 'WebHID failed. Check permission and reconnect the module.',
          );
        }
      },
      {once: true},
    );
    try {
      const device = granted
        ? await connectGrantedDynamic(navigator.hid, controller)
        : await connectDynamic(navigator.hid, controller);
      if (!controller.signal.aborted) {
        if (device) {
          setConnection({session: controller, dynamic: device});
        } else {
          controller.abort();
        }
      }
    } catch (error) {
      controller.abort(error);
    }
  }

  useEffect(() => {
    if (!navigator.hid || autoConnectStarted.current) return;
    autoConnectStarted.current = true;
    void connect(true);
  }, []);

  function disconnect() {
    session?.abort(
      uploading
        ? new Error(
            'Transfer stopped. Unplug and reconnect the module before retrying.',
          )
        : undefined,
    );
  }

  const tabLabels: Record<string, string> = {
    eink: t('E-Ink'),
    rgb: t('RGB'),
    knob: t('Knob'),
    demo: t('Demo'),
    screen: t('Screen'),
    settings: t('Settings'),
    device: t('Device'),
  };

  return (
    <CenterPane>
      <DynamicContent>
        <Header>
          <HeaderText>
            <h1>HW-75 Dynamic</h1>
            <Status role="status">
              {!navigator.hid ? (
                t('WebHID requires Chrome or Edge on localhost or HTTPS.')
              ) : dynamic ? (
                <>
                  App {dynamic.version.app} · ZMK {dynamic.version.zmk} · Zephyr{' '}
                  {dynamic.version.zephyr}
                </>
              ) : session ? (
                t('Checking Dynamic module…')
              ) : (
                t(
                  'Select HW-75 Dynamic in normal USB mode. No VIA keyboard is needed.',
                )
              )}
            </Status>
          </HeaderText>
          <Actions>
            {session ? (
              <AccentButton onClick={disconnect}>
                {uploading
                  ? t('Stop and disconnect')
                  : dynamic
                    ? t('Disconnect')
                    : t('Cancel')}
              </AccentButton>
            ) : (
              <AccentButton disabled={!navigator.hid} onClick={() => connect()}>
                {t('Connect Dynamic')}
              </AccentButton>
            )}
          </Actions>
        </Header>
        {dynamic && (
          <>
            <Tabs role="tablist">
              {available.map((key) => (
                <TabButton
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === key}
                  $active={activeTab === key}
                  disabled={uploading && activeTab !== key}
                  onClick={() => setTab(key)}
                >
                  {tabLabels[key]}
                </TabButton>
              ))}
            </Tabs>
            {activeTab === 'eink' && (
              <DynamicEinkTab
                driver={dynamic}
                signal={session!.signal}
                onUploadingChange={setUploading}
              />
            )}
            {activeTab === 'rgb' && (
              <DynamicRgbTab driver={dynamic} signal={session!.signal} />
            )}
            {activeTab === 'knob' && (
              <DynamicKnobTab driver={dynamic} signal={session!.signal} />
            )}
            {activeTab === 'demo' && (
              <DynamicDemoTab driver={dynamic} signal={session!.signal} />
            )}
            {activeTab === 'screen' && (
              <DynamicScreenTab driver={dynamic} signal={session!.signal} />
            )}
            {activeTab === 'settings' && (
              <DynamicSettingsTab driver={dynamic} signal={session!.signal} />
            )}
            {activeTab === 'device' && <DynamicDeviceTab driver={dynamic} />}
          </>
        )}
        {!dynamic && (
          <Hint>
            {t(
              'Connect a HW-75 Dynamic module to configure its E-Ink display, RGB lighting and FOC knob.',
            )}
          </Hint>
        )}
        {error && <ErrorMessage role="alert">{t(error)}</ErrorMessage>}
      </DynamicContent>
    </CenterPane>
  );
}
