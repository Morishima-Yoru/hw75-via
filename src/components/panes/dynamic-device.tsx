import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import type {DynamicDriver} from 'src/utils/zmkx';
import {FEATURE_IDS} from 'src/utils/zmkx-protocol';
import {
  Field,
  FieldBody,
  Metric,
  MetricGrid,
  MetricLabel,
  MetricValue,
  Panel,
  StatusMessage,
} from './dynamic-ui';

const LinkRow = styled.div`
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
  font-size: 14px;

  a {
    color: var(--color_accent);
  }
`;

const FEATURE_NAMES: readonly {key: string; label: string}[] = [
  {key: 'rgb', label: 'RGB'},
  {key: 'rgbFullControl', label: 'RGB full control'},
  {key: 'rgbIndicator', label: 'RGB indicator'},
  {key: 'rgbIndicatorEffect', label: 'RGB indicator effect'},
  {key: 'eink', label: 'E-Ink'},
  {key: 'knob', label: 'Knob'},
  {key: 'knobPrefs', label: 'Knob preferences'},
  {key: 'knobProfileSwitch', label: 'Knob profile switch'},
  {key: 'knobSpringReport', label: 'Knob spring report'},
  {key: 'knobLayout', label: 'Knob layout'},
  {key: 'knobDynamicKeybind', label: 'Knob dynamic keybind'},
];

const KNOWN_FEATURE_IDS = new Set<number>(Object.values(FEATURE_IDS));

export function DynamicDeviceTab({driver}: {driver: DynamicDriver}) {
  const {t} = useTranslation();
  const hex = (value: number) => value.toString(16).padStart(4, '0');
  const unknownFeatures = [...driver.rawFeatures].filter(
    (id) => !KNOWN_FEATURE_IDS.has(id),
  );

  return (
    <div style={{display: 'grid', gap: '16px'}}>
      <Panel>
        <h2>{t('Device')}</h2>
        <MetricGrid>
          <Metric>
            <MetricLabel>{t('Product')}</MetricLabel>
            <MetricValue>{driver.device.productName ?? '---'}</MetricValue>
          </Metric>
          <Metric>
            <MetricLabel>VID</MetricLabel>
            <MetricValue>{hex(driver.device.vendorId)}</MetricValue>
          </Metric>
          <Metric>
            <MetricLabel>PID</MetricLabel>
            <MetricValue>{hex(driver.device.productId)}</MetricValue>
          </Metric>
        </MetricGrid>
      </Panel>
      <Panel>
        <h2>{t('Firmware')}</h2>
        <Field>
          <span>{t('Firmware version')}</span>
          <FieldBody>
            <a
              href={`https://github.com/xingrz/zmk-config_helloword_hw-75/tree/${driver.version.app}`}
              target="_blank"
              rel="noreferrer"
            >
              <code>{driver.version.app}</code>
            </a>
          </FieldBody>
        </Field>
        <Field>
          <span>{t('ZMK version')}</span>
          <FieldBody>
            <a
              href={`https://github.com/xingrz/zmk/tree/${driver.version.zmk}`}
              target="_blank"
              rel="noreferrer"
            >
              <code>{driver.version.zmk}</code>
            </a>
          </FieldBody>
        </Field>
        <Field>
          <span>{t('Zephyr version')}</span>
          <FieldBody>
            <a
              href={`https://github.com/zephyrproject-rtos/zephyr/tree/${driver.version.zephyr}`}
              target="_blank"
              rel="noreferrer"
            >
              <code>{driver.version.zephyr}</code>
            </a>
          </FieldBody>
        </Field>
      </Panel>
      <Panel>
        <h2>{t('Features')}</h2>
        <Field>
          <span>{t('Enabled')}</span>
          <FieldBody>
            {driver.features.size ? (
              [...driver.features]
                .map(
                  (key) =>
                    FEATURE_NAMES.find((item) => item.key === key)?.label ??
                    key,
                )
                .join(', ')
            ) : (
              <StatusMessage>{t('None')}</StatusMessage>
            )}
            {unknownFeatures.length > 0 && (
              <StatusMessage>
                {t('Unknown feature IDs: {{ids}}', {
                  ids: unknownFeatures.join(', '),
                })}
              </StatusMessage>
            )}
          </FieldBody>
        </Field>
        <LinkRow>
          <a
            href="https://github.com/Morishima-Yoru/hw75-zmk-config/issues"
            target="_blank"
            rel="noreferrer"
          >
            {t('Report Firmware Issue')}
          </a>
          <a
            href="https://github.com/Morishima-Yoru/hw75-zmk-config"
            target="_blank"
            rel="noreferrer"
          >
            {t('HW75 ZMK firmware source')}
          </a>
        </LinkRow>
      </Panel>
    </div>
  );
}
