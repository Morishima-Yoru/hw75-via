import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import type {DynamicDriver} from 'src/utils/zmkx';
import {isKnownFeatureId} from 'src/utils/zmkx-protocol';
import {
  Field,
  GroupHeading,
  HintText,
  ValueText,
} from './dynamic-fields-ui';

const LinkRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 18px;
  margin: 12px 4px 0;
  font-size: 14px;

  a {
    color: var(--color_accent);
  }
`;

export function DynamicDeviceFields({driver}: {driver: DynamicDriver}) {
  const {t} = useTranslation();
  const hex = (value: number) =>
    `0x${value.toString(16).padStart(4, '0')}`;
  const unknownFeatures = [...driver.rawFeatures].filter(
    (id) => !isKnownFeatureId(id),
  );

  return (
    <>
      <GroupHeading>{t('Device')}</GroupHeading>
      <Field label={t('Product')}>
        <ValueText>{driver.device.productName ?? '---'}</ValueText>
      </Field>
      <Field label={t('Vendor ID')}>
        <ValueText>{hex(driver.device.vendorId)}</ValueText>
      </Field>
      <Field label={t('Product ID')}>
        <ValueText>{hex(driver.device.productId)}</ValueText>
      </Field>
      {unknownFeatures.length > 0 && (
        <HintText>
          {t('Unknown feature IDs: {{ids}}', {
            ids: unknownFeatures.join(', '),
          })}
        </HintText>
      )}
      <GroupHeading>{t('Firmware')}</GroupHeading>
      <Field label={t('Application')}>
        <ValueText>
          <a
            href={`https://github.com/xingrz/zmk-config_helloword_hw-75/tree/${driver.version.app}`}
            target="_blank"
            rel="noreferrer"
          >
            <code>{driver.version.app}</code>
          </a>
        </ValueText>
      </Field>
      <Field label="ZMK">
        <ValueText>
          <a
            href={`https://github.com/xingrz/zmk/tree/${driver.version.zmk}`}
            target="_blank"
            rel="noreferrer"
          >
            <code>{driver.version.zmk}</code>
          </a>
        </ValueText>
      </Field>
      <Field label="Zephyr">
        <ValueText>
          <a
            href={`https://github.com/zephyrproject-rtos/zephyr/tree/${driver.version.zephyr}`}
            target="_blank"
            rel="noreferrer"
          >
            <code>{driver.version.zephyr}</code>
          </a>
        </ValueText>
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
    </>
  );
}
