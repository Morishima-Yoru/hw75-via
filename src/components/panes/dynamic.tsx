import {useEffect, useState, useSyncExternalStore} from 'react';
import {useTranslation} from 'react-i18next';
import {
  createDynamicSession,
  createWebHidPort,
  dynamicTabs,
  resolveDynamicTab,
  type DynamicTab,
} from 'src/utils/dynamic-session';
import {useDynamicResourceHost} from 'src/utils/dynamic-resource-host';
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

export function DynamicPane() {
  const {t} = useTranslation();
  const [session] = useState(() =>
    createDynamicSession(createWebHidPort(navigator.hid)),
  );
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const [tab, setTab] = useState<DynamicTab>('eink');
  const {status, available, uploading} = state;
  const dynamic = status === 'connected' ? state.driver : undefined;
  const signal =
    status === 'connecting' || status === 'connected'
      ? state.signal
      : undefined;
  const active = signal !== undefined;
  const error = status === 'error' ? state.error : undefined;
  const tabs = dynamic ? dynamicTabs(dynamic) : [];
  const activeTab = resolveDynamicTab(tabs, tab);
  const host = useDynamicResourceHost(dynamic, signal);

  useEffect(() => {
    void session.autoConnect();
    return session.dispose;
  }, [session]);

  const tabLabels: Record<DynamicTab, string> = {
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
              {!available ? (
                t('WebHID requires Chrome or Edge on localhost or HTTPS.')
              ) : dynamic ? (
                <>
                  App {dynamic.version.app} · ZMK {dynamic.version.zmk} · Zephyr{' '}
                  {dynamic.version.zephyr}
                </>
              ) : active ? (
                t('Checking Dynamic module…')
              ) : (
                t(
                  'Select HW-75 Dynamic in normal USB mode. No VIA keyboard is needed.',
                )
              )}
            </Status>
          </HeaderText>
          <Actions>
            {active ? (
              <AccentButton onClick={() => session.disconnect()}>
                {uploading
                  ? t('Stop and disconnect')
                  : dynamic
                    ? t('Disconnect')
                    : t('Cancel')}
              </AccentButton>
            ) : (
              <AccentButton
                disabled={!available}
                onClick={() => void session.connect()}
              >
                {t('Connect Dynamic')}
              </AccentButton>
            )}
          </Actions>
        </Header>
        {dynamic && host && (
          <>
            <Tabs role="tablist">
              {tabs.map((key) => (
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
                signal={signal!}
                onUploadingChange={session.setUploading}
              />
            )}
            {activeTab === 'rgb' && (
              <DynamicRgbTab driver={dynamic} host={host} />
            )}
            {activeTab === 'knob' && (
              <DynamicKnobTab driver={dynamic} host={host} />
            )}
            {activeTab === 'demo' && (
              <DynamicDemoTab driver={dynamic} signal={signal!} host={host} />
            )}
            {activeTab === 'screen' && (
              <DynamicScreenTab
                driver={dynamic}
                signal={signal!}
                host={host}
              />
            )}
            {activeTab === 'settings' && (
              <DynamicSettingsTab driver={dynamic} host={host} />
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
