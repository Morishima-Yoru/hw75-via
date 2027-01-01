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

export function isDynamicFailure(reason: unknown): reason is DynamicFailure {
  return reason instanceof DynamicFailure;
}

export const SESSION_ERROR_CODES = [
  'noDeviceSelected',
  'selectDevice',
  'disconnected',
  'timedOut',
  'invalidInterface',
  'invalidReply',
  'transferStopped',
  'webHidFailed',
] as const satisfies readonly Exclude<
  DynamicFailureCode,
  'unsupportedFeature'
>[];

export type DynamicErrorCode = (typeof SESSION_ERROR_CODES)[number];

export const DYNAMIC_ERROR_MESSAGES = Object.fromEntries(
  SESSION_ERROR_CODES.map((code) => [code, DYNAMIC_FAILURE_MESSAGES[code]]),
) as Record<DynamicErrorCode, string>;

export type ClassifiedFailure =
  {readonly code: DynamicErrorCode} | {readonly message: string};

function isDynamicErrorCode(code: string): code is DynamicErrorCode {
  return Object.prototype.hasOwnProperty.call(DYNAMIC_ERROR_MESSAGES, code);
}

export function classifyDynamicFailure(
  reason: unknown,
): ClassifiedFailure | undefined {
  if (isDynamicFailure(reason)) {
    return isDynamicErrorCode(reason.code)
      ? {code: reason.code}
      : {message: reason.message};
  }
  const failure = reason as
    {name?: unknown; message?: unknown} | null | undefined;
  if (failure?.name === 'AbortError') return undefined;
  if (failure?.name === 'NotFoundError') return {code: 'noDeviceSelected'};
  if (failure?.name === 'Error' && typeof failure.message === 'string') {
    return {message: failure.message};
  }
  return {code: 'webHidFailed'};
}

export function dynamicErrorMessage(failure: ClassifiedFailure): string {
  return 'code' in failure
    ? DYNAMIC_ERROR_MESSAGES[failure.code]
    : failure.message;
}

// Product errors carry user-facing messages; runtime errors use the fallback.
export function dynamicFailureMessage(
  error: unknown,
  fallback: string,
): string {
  return error instanceof Error &&
    (error.name === 'Error' || isDynamicFailure(error))
    ? error.message
    : fallback;
}
