import type {IconDefinition} from '@fortawesome/fontawesome-svg-core';
import {
  faGear,
  faImage,
  faLightbulb,
  faMicrochip,
  faSliders,
  faTv,
} from '@fortawesome/free-solid-svg-icons';
import {dynamicCapabilities} from './dynamic-capabilities';
import type {DynamicDriver} from './zmkx-driver';
import type {DynamicFeature} from './zmkx-features';

export type DynamicTab =
  'eink' | 'rgb' | 'knob' | 'screen' | 'settings' | 'device';

export type DynamicSection = {
  readonly key: DynamicTab;
  readonly gate: DynamicFeature | null;
  readonly label: string;
  readonly blurb: string;
  readonly icon: IconDefinition;
};

const DEVICE_SECTION: DynamicSection = {
  key: 'device',
  gate: null,
  label: 'Device',
  blurb: 'Firmware versions and identifiers.',
  icon: faMicrochip,
};

export const DYNAMIC_SECTIONS: readonly DynamicSection[] = [
  {
    key: 'eink',
    gate: 'eink',
    label: 'E-Ink',
    blurb: 'Preview and upload a monochrome image to the panel.',
    icon: faImage,
  },
  {
    key: 'rgb',
    gate: 'rgb',
    label: 'RGB',
    blurb: 'Underglow and status indicator lighting.',
    icon: faLightbulb,
  },
  {
    key: 'knob',
    gate: 'knob',
    label: 'Knob',
    blurb: 'FOC knob functions, modes and keybinds.',
    icon: faSliders,
  },
  {
    key: 'screen',
    gate: 'screen',
    label: 'Screen',
    blurb: 'OLED pages, VU meter and page order.',
    icon: faTv,
  },
  {
    key: 'settings',
    gate: 'screen',
    label: 'Settings',
    blurb: 'OLED language and gesture timing.',
    icon: faGear,
  },
  DEVICE_SECTION,
];

export const DYNAMIC_SECTION_KEYS: readonly DynamicTab[] =
  DYNAMIC_SECTIONS.map((section) => section.key);

const BY_KEY = new Map(
  DYNAMIC_SECTIONS.map((section) => [section.key, section] as const),
);

export function dynamicSection(key: DynamicTab): DynamicSection {
  return BY_KEY.get(key) ?? DEVICE_SECTION;
}

export function dynamicTabs(
  driver: Pick<DynamicDriver, 'supports'>,
): DynamicTab[] {
  const caps = dynamicCapabilities(driver);
  return DYNAMIC_SECTIONS.filter(
    (section) => section.gate === null || caps[section.gate],
  ).map((section) => section.key);
}

export function dynamicVisibleSections(
  available: readonly DynamicTab[],
): DynamicSection[] {
  return DYNAMIC_SECTIONS.filter((section) => available.includes(section.key));
}

export function resolveDynamicTab(
  available: readonly DynamicTab[],
  requested: string,
): DynamicTab {
  const match = available.find((tab) => tab === requested);
  return match ?? available[0] ?? 'device';
}
