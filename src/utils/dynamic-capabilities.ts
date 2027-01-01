import type {DynamicDriver} from './zmkx-driver';
import {FEATURES, type DynamicFeature} from './zmkx-features';

export type DynamicCapabilities = Readonly<Record<DynamicFeature, boolean>>;

export function dynamicCapabilities(
  driver: Pick<DynamicDriver, 'supports'>,
): DynamicCapabilities {
  return Object.fromEntries(
    FEATURES.map(({key}) => [key, driver.supports(key)] as const),
  ) as DynamicCapabilities;
}
