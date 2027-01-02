import type {DynamicSessionStatus} from './dynamic-session';

export type DynamicConnectionFacts = {
  readonly status: DynamicSessionStatus;
  readonly available: boolean;
  readonly busy: boolean;
  readonly hasDriver: boolean;
  readonly hasSignal: boolean;
  readonly hostReady: boolean;
  readonly productName?: string;
  readonly error?: string;
};

export type DynamicStatusMessage =
  | 'HW-75 Dynamic disconnected.'
  | 'WebHID requires Chrome or Edge on localhost or HTTPS.'
  | 'Checking Dynamic module…';

export type DynamicStatusDescriptor =
  | {
      readonly kind: 'connected';
      readonly message: 'Connected';
      readonly productName: string;
    }
  | {readonly kind: 'message'; readonly message: DynamicStatusMessage};

export type DynamicHeadAction = {
  readonly kind: 'disconnect' | 'stop' | 'cancel';
  readonly label: 'Disconnect' | 'Stop and disconnect' | 'Cancel';
};

export type DynamicEmptyState = {
  readonly variant: 'checking' | 'disconnected';
  readonly title: 'Checking Dynamic module…' | 'No device connected';
  readonly body:
    | 'Select HW-75 Dynamic in normal USB mode. No VIA keyboard is needed.'
    | 'Connect the HW-75 Dynamic to edit its E-Ink, RGB, knob and screen settings.';
  readonly canConnect: boolean;
  readonly connectLabel: 'Connect';
};

export type DynamicStatus = {
  readonly connected: boolean;
  readonly activeSession: boolean;
  readonly status: DynamicStatusDescriptor;
  readonly headAction?: DynamicHeadAction;
  readonly emptyState?: DynamicEmptyState;
  readonly error?: string;
};

export function describeDynamicConnection(
  facts: DynamicConnectionFacts,
): DynamicStatus {
  const {available, busy} = facts;
  const activeSession =
    (facts.status === 'connecting' || facts.status === 'connected') &&
    facts.hasSignal;
  const connected =
    facts.status === 'connected' &&
    facts.hasDriver &&
    facts.hasSignal &&
    facts.hostReady;

  const status: DynamicStatusDescriptor = connected
    ? {
        kind: 'connected',
        message: 'Connected',
        productName: facts.productName ?? 'HW-75 Dynamic',
      }
    : !available
      ? {
          kind: 'message',
          message: 'WebHID requires Chrome or Edge on localhost or HTTPS.',
        }
      : facts.status === 'connecting'
        ? {kind: 'message', message: 'Checking Dynamic module…'}
        : {kind: 'message', message: 'HW-75 Dynamic disconnected.'};

  const headAction: DynamicHeadAction | undefined = activeSession
    ? busy
      ? {kind: 'stop', label: 'Stop and disconnect'}
      : connected
        ? {kind: 'disconnect', label: 'Disconnect'}
        : {kind: 'cancel', label: 'Cancel'}
    : undefined;

  return {
    connected,
    activeSession,
    status,
    headAction,
    emptyState: connected
      ? undefined
      : activeSession
        ? {
            variant: 'checking',
            title: 'Checking Dynamic module…',
            body: 'Select HW-75 Dynamic in normal USB mode. No VIA keyboard is needed.',
            canConnect: false,
            connectLabel: 'Connect',
          }
        : {
            variant: 'disconnected',
            title: 'No device connected',
            body: 'Connect the HW-75 Dynamic to edit its E-Ink, RGB, knob and screen settings.',
            canConnect: available,
            connectLabel: 'Connect',
          },
    error: facts.status === 'error' ? facts.error : undefined,
  };
}
