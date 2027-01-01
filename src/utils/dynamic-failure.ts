/**
 * Typed failure contract shared by the HW-75 Dynamic transport and session
 * boundaries.
 *
 * Producers throw `DynamicFailure` values carrying a stable `code` and an
 * English fallback message. Consumers classify by `code` instead of matching
 * message text, so wording changes cannot silently change failure identity.
 */
export const DYNAMIC_FAILURE_MESSAGES = {
  noDeviceSelected: 'No device selected.',
  selectDevice: 'Select one available HW-75 Dynamic in normal mode.',
  disconnected: 'HW-75 Dynamic disconnected.',
  timedOut: 'HW-75 Dynamic timed out.',
  invalidInterface: 'Invalid HW-75 Dynamic interface.',
  invalidReply: 'Invalid reply from HW-75 Dynamic.',
  transferStopped:
    'Transfer stopped. Unplug and reconnect the module before retrying.',
  webHidFailed: 'WebHID failed. Check permission and reconnect the module.',
  unsupportedFeature: 'HW-75 Dynamic does not support this feature.',
} as const;

export type DynamicFailureCode = keyof typeof DYNAMIC_FAILURE_MESSAGES;

export const INVALID_REPLY = DYNAMIC_FAILURE_MESSAGES.invalidReply;

export class DynamicFailure extends Error {
  readonly code: DynamicFailureCode;

  constructor(
    code: DynamicFailureCode,
    message: string = DYNAMIC_FAILURE_MESSAGES[code],
  ) {
    super(message);
    this.name = 'DynamicFailure';
    this.code = code;
  }
}

export function dynamicFailure(
  code: DynamicFailureCode,
  message?: string,
): DynamicFailure {
  return new DynamicFailure(code, message);
}

export function isDynamicFailure(reason: unknown): reason is DynamicFailure {
  return reason instanceof DynamicFailure;
}
