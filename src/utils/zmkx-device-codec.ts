import {DynamicFailure} from './dynamic-failure';
import {featureById} from './zmkx-features';
import type {DynamicInfo} from './zmkx-types';
import {bytesField, parseFields, replyPayload, textField} from './zmkx-wire';

const VERSION_REQUEST = Uint8Array.of(4, 0x08, 1, 0x12, 0);

function readVersion(body: Uint8Array): DynamicInfo {
  const version = replyPayload(body, 1, 3);
  const text = (id: number) => {
    const value = textField(version, id, true)?.trim();
    if (!value) throw new DynamicFailure('invalidReply');
    return value;
  };
  const enabled = new Set<number>();
  const seen = new Set<number>();
  const featureBytes = bytesField(version, 4, false);
  if (featureBytes) {
    for (const field of parseFields(featureBytes)) {
      if (field.wire !== 0 || (field.value !== 0 && field.value !== 1)) {
        throw new DynamicFailure('invalidReply');
      }
      if (seen.has(field.id)) throw new DynamicFailure('invalidReply');
      seen.add(field.id);
      if (field.value === 1) enabled.add(field.id);
    }
  }
  const rawFeatures = [...enabled].sort((a, b) => a - b);
  const features = rawFeatures.flatMap((id) => {
    const feature = featureById(id);
    return feature ? [feature] : [];
  });
  return {
    zephyr: text(1),
    zmk: text(2),
    app: text(3),
    features,
    rawFeatures,
  };
}

export const deviceCodec = {
  request: VERSION_REQUEST,
  read: readVersion,
};
