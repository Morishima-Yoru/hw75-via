import type {IconProp} from '@fortawesome/fontawesome-svg-core';
import {
  faBrush,
  faBug,
  faTerminal,
  faGear,
  faImage,
  faKeyboard,
  faStethoscope,
} from '@fortawesome/free-solid-svg-icons';
import type {ComponentType} from 'react';
import {firmwareUpdateIcon} from '../components/icons/firmware-update';
import {ConfigurePane} from '../components/panes/configure';
import {Debug} from '../components/panes/debug';
import {DesignTab} from '../components/panes/design';
import {DynamicPane} from '../components/panes/dynamic';
import {Settings} from '../components/panes/settings';
import {Test} from '../components/panes/test';
import {ErrorsPaneConfig} from '../components/panes/errors';
import {HIDConsole} from '../components/panes/hid-console';

import {FirmwareUpdate} from '../components/panes/firmware-update';

export type PaneConfig = {
  key: string;
  component: ComponentType<any>;
  icon: IconProp;
  title: string;
  path: string;
  allowWithoutHID?: boolean;
  hideCanvas?: boolean;
};

const PANES: PaneConfig[] = [
  {
    key: 'default',
    component: ConfigurePane,
    icon: faKeyboard,
    title: 'Configure',
    path: '/',
  },
  {
    key: 'test',
    component: Test,
    icon: faStethoscope,
    path: '/test',
    title: 'Key Tester',
  },
  {
    key: 'dynamic',
    component: DynamicPane,
    icon: faImage,
    path: '/dynamic',
    title: 'Dynamic',
    allowWithoutHID: true,
    hideCanvas: true,
  },
  {
    key: 'design',
    component: DesignTab,
    icon: faBrush,
    path: '/design',
    title: 'Design',
  },
  {
    key: 'console',
    component: HIDConsole,
    icon: faTerminal,
    path: '/console',
    title: 'HID Console',
    hideCanvas: true,
  },
  {
    key: 'firmware',
    component: FirmwareUpdate,
    icon: firmwareUpdateIcon,
    path: '/firmware',
    title: 'Firmware Update',
    hideCanvas: true,
  },
  {
    key: 'settings',
    component: Settings,
    icon: faGear,
    path: '/settings',
    title: 'Settings',
    hideCanvas: true,
  },
  {
    key: 'debug',
    icon: faBug,
    component: Debug,
    path: '/debug',
    title: 'Debug',
  },
  ErrorsPaneConfig,
];

export default PANES;

export const paneAllowsWithoutHID = (path: string) =>
  PANES.some((pane) => pane.path === path && pane.allowWithoutHID);

export const paneHidesCanvas = (path: string) =>
  path === ErrorsPaneConfig.path ||
  PANES.some((pane) => pane.path === path && pane.hideCanvas);
