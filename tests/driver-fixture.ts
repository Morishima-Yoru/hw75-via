import type {DynamicDriver, DynamicFeature} from '../src/utils/zmkx';

export function driverWith(...supported: DynamicFeature[]): DynamicDriver {
  return {
    supports: (feature: DynamicFeature) => supported.includes(feature),
  } as unknown as DynamicDriver;
}
