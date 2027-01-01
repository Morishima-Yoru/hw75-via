import {useTranslation} from 'react-i18next';
import type {DynamicDriver} from 'src/utils/zmkx';
import {Field, GroupHeading, ValueText} from './dynamic-fields-ui';

export function DynamicDeviceFields({driver}: {driver: DynamicDriver}) {
  const {t} = useTranslation();
  const hex = (value: number) =>
    `0x${value.toString(16).padStart(4, '0')}`;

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
    </>
  );
}
