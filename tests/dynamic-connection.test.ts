import {expect, test} from 'bun:test';
import {
  describeDynamicConnection,
  type DynamicConnectionFacts,
} from '../src/utils/dynamic-connection';

const baseFacts: DynamicConnectionFacts = {
  status: 'idle',
  available: true,
  busy: false,
  hasDriver: false,
  hasSignal: false,
  hostReady: false,
};

test('reports an idle available session as disconnected with a connect prompt', () => {
  expect(describeDynamicConnection(baseFacts)).toEqual({
    connected: false,
    activeSession: false,
    status: {kind: 'message', message: 'HW-75 Dynamic disconnected.'},
    headAction: undefined,
    emptyState: {
      variant: 'disconnected',
      title: 'No device connected',
      body: 'Connect the HW-75 Dynamic to edit its E-Ink, RGB, knob and screen settings.',
      canConnect: true,
      connectLabel: 'Connect',
    },
    error: undefined,
  });
});

test('reports a fully ready session as connected with a disconnect action', () => {
  expect(
    describeDynamicConnection({
      ...baseFacts,
      status: 'connected',
      hasDriver: true,
      hasSignal: true,
      hostReady: true,
      productName: 'HW-75 Dynamic Pro',
    }),
  ).toEqual({
    connected: true,
    activeSession: true,
    status: {
      kind: 'connected',
      message: 'Connected',
      productName: 'HW-75 Dynamic Pro',
    },
    headAction: {kind: 'disconnect', label: 'Disconnect'},
    emptyState: undefined,
    error: undefined,
  });
});

test('reports an active connecting session with cancel action and checking copy', () => {
  expect(
    describeDynamicConnection({
      ...baseFacts,
      status: 'connecting',
      hasSignal: true,
    }),
  ).toEqual({
    connected: false,
    activeSession: true,
    status: {kind: 'message', message: 'Checking Dynamic module…'},
    headAction: {kind: 'cancel', label: 'Cancel'},
    emptyState: {
      variant: 'checking',
      title: 'Checking Dynamic module…',
      body: 'Select HW-75 Dynamic in normal USB mode. No VIA keyboard is needed.',
      canConnect: false,
      connectLabel: 'Connect',
    },
    error: undefined,
  });
});

test('surfaces an error session as disconnected with the error and connect prompt', () => {
  expect(
    describeDynamicConnection({
      ...baseFacts,
      status: 'error',
      error: 'WebHID permission was denied.',
    }),
  ).toEqual({
    connected: false,
    activeSession: false,
    status: {kind: 'message', message: 'HW-75 Dynamic disconnected.'},
    headAction: undefined,
    emptyState: {
      variant: 'disconnected',
      title: 'No device connected',
      body: 'Connect the HW-75 Dynamic to edit its E-Ink, RGB, knob and screen settings.',
      canConnect: true,
      connectLabel: 'Connect',
    },
    error: 'WebHID permission was denied.',
  });
});

test('falls back to checking copy when the resource host is not ready', () => {
  expect(
    describeDynamicConnection({
      ...baseFacts,
      status: 'connected',
      hasDriver: true,
      hasSignal: true,
      hostReady: false,
      productName: 'HW-75 Dynamic',
    }),
  ).toEqual({
    connected: false,
    activeSession: true,
    status: {kind: 'message', message: 'HW-75 Dynamic disconnected.'},
    headAction: {kind: 'cancel', label: 'Cancel'},
    emptyState: {
      variant: 'checking',
      title: 'Checking Dynamic module…',
      body: 'Select HW-75 Dynamic in normal USB mode. No VIA keyboard is needed.',
      canConnect: false,
      connectLabel: 'Connect',
    },
    error: undefined,
  });
});

test('defaults an absent product name to HW-75 Dynamic', () => {
  expect(
    describeDynamicConnection({
      ...baseFacts,
      status: 'connected',
      hasDriver: true,
      hasSignal: true,
      hostReady: true,
    }).status,
  ).toEqual({
    kind: 'connected',
    message: 'Connected',
    productName: 'HW-75 Dynamic',
  });
});

test('lets busy override the head action for connected and connecting sessions', () => {
  const connectedBusy = describeDynamicConnection({
    ...baseFacts,
    status: 'connected',
    busy: true,
    hasDriver: true,
    hasSignal: true,
    hostReady: true,
  });
  const connectingBusy = describeDynamicConnection({
    ...baseFacts,
    status: 'connecting',
    busy: true,
    hasSignal: true,
  });

  expect(connectedBusy.connected).toBe(true);
  expect(connectedBusy.headAction).toEqual({
    kind: 'stop',
    label: 'Stop and disconnect',
  });
  expect(connectingBusy.connected).toBe(false);
  expect(connectingBusy.headAction).toEqual({
    kind: 'stop',
    label: 'Stop and disconnect',
  });
});

test('hides the head action and connect button when unavailable while idle', () => {
  expect(
    describeDynamicConnection({...baseFacts, available: false}),
  ).toEqual({
    connected: false,
    activeSession: false,
    status: {
      kind: 'message',
      message: 'WebHID requires Chrome or Edge on localhost or HTTPS.',
    },
    headAction: undefined,
    emptyState: {
      variant: 'disconnected',
      title: 'No device connected',
      body: 'Connect the HW-75 Dynamic to edit its E-Ink, RGB, knob and screen settings.',
      canConnect: false,
      connectLabel: 'Connect',
    },
    error: undefined,
  });
});

test('prefers the WebHID requirement over checking while connecting unavailable', () => {
  expect(
    describeDynamicConnection({
      ...baseFacts,
      status: 'connecting',
      available: false,
      hasSignal: true,
    }),
  ).toEqual({
    connected: false,
    activeSession: true,
    status: {
      kind: 'message',
      message: 'WebHID requires Chrome or Edge on localhost or HTTPS.',
    },
    headAction: {kind: 'cancel', label: 'Cancel'},
    emptyState: {
      variant: 'checking',
      title: 'Checking Dynamic module…',
      body: 'Select HW-75 Dynamic in normal USB mode. No VIA keyboard is needed.',
      canConnect: false,
      connectLabel: 'Connect',
    },
    error: undefined,
  });
});

test('keeps connected status even when available reports false', () => {
  const view = describeDynamicConnection({
    ...baseFacts,
    status: 'connected',
    available: false,
    hasDriver: true,
    hasSignal: true,
    hostReady: true,
    productName: 'Custom Panel',
  });

  expect(view.connected).toBe(true);
  expect(view.status).toEqual({
    kind: 'connected',
    message: 'Connected',
    productName: 'Custom Panel',
  });
});

test('encodes driver and signal gating from raw facts', () => {
  expect(
    describeDynamicConnection({
      ...baseFacts,
      status: 'connected',
      hasDriver: false,
      hasSignal: true,
      hostReady: true,
    }),
  ).toMatchObject({
    connected: false,
    activeSession: true,
    headAction: {kind: 'cancel', label: 'Cancel'},
    emptyState: {variant: 'checking'},
  });

  expect(
    describeDynamicConnection({
      ...baseFacts,
      status: 'connected',
      hasDriver: true,
      hasSignal: false,
      hostReady: true,
    }),
  ).toMatchObject({
    connected: false,
    activeSession: false,
    status: {kind: 'message', message: 'HW-75 Dynamic disconnected.'},
    headAction: undefined,
    emptyState: {variant: 'disconnected', canConnect: true},
  });

  expect(
    describeDynamicConnection({
      ...baseFacts,
      status: 'idle',
      hasDriver: true,
      hasSignal: true,
      hostReady: true,
    }),
  ).toMatchObject({
    connected: false,
    activeSession: false,
    headAction: undefined,
  });

  expect(
    describeDynamicConnection({
      ...baseFacts,
      status: 'error',
      hasDriver: true,
      hasSignal: true,
      hostReady: true,
      error: 'Failed.',
    }),
  ).toMatchObject({
    connected: false,
    activeSession: false,
    status: {kind: 'message', message: 'HW-75 Dynamic disconnected.'},
    headAction: undefined,
    emptyState: {variant: 'disconnected', canConnect: true},
    error: 'Failed.',
  });
});

test('keeps checking status without an active session when connecting lacks a signal', () => {
  const view = describeDynamicConnection({
    ...baseFacts,
    status: 'connecting',
    hasSignal: false,
  });

  expect(view).toMatchObject({
    connected: false,
    activeSession: false,
    status: {kind: 'message', message: 'Checking Dynamic module…'},
    headAction: undefined,
    emptyState: {variant: 'disconnected', canConnect: true},
  });
});

test('passes error through only for the error status', () => {
  expect(
    describeDynamicConnection({
      ...baseFacts,
      status: 'idle',
      error: 'Stale error.',
    }).error,
  ).toBeUndefined();
  expect(
    describeDynamicConnection({
      ...baseFacts,
      status: 'connected',
      hasDriver: true,
      hasSignal: true,
      hostReady: true,
      error: 'Stale error.',
    }).error,
  ).toBeUndefined();
});

test('maps status, availability, busy and host readiness across the matrix', () => {
  const rows = [
    {
      facts: {...baseFacts},
      expected: {
        connected: false,
        activeSession: false,
        status: {kind: 'message', message: 'HW-75 Dynamic disconnected.'},
        headAction: undefined,
        emptyVariant: 'disconnected',
        canConnect: true,
      },
    },
    {
      facts: {...baseFacts, available: false, busy: true},
      expected: {
        connected: false,
        activeSession: false,
        status: {
          kind: 'message',
          message: 'WebHID requires Chrome or Edge on localhost or HTTPS.',
        },
        headAction: undefined,
        emptyVariant: 'disconnected',
        canConnect: false,
      },
    },
    {
      facts: {...baseFacts, status: 'connecting' as const, hasSignal: true},
      expected: {
        connected: false,
        activeSession: true,
        status: {kind: 'message', message: 'Checking Dynamic module…'},
        headAction: {kind: 'cancel', label: 'Cancel'},
        emptyVariant: 'checking',
        canConnect: false,
      },
    },
    {
      facts: {
        ...baseFacts,
        status: 'connecting' as const,
        hasSignal: true,
        busy: true,
      },
      expected: {
        connected: false,
        activeSession: true,
        status: {kind: 'message', message: 'Checking Dynamic module…'},
        headAction: {kind: 'stop', label: 'Stop and disconnect'},
        emptyVariant: 'checking',
        canConnect: false,
      },
    },
    {
      facts: {
        ...baseFacts,
        status: 'connected' as const,
        hasDriver: true,
        hasSignal: true,
        hostReady: true,
      },
      expected: {
        connected: true,
        activeSession: true,
        status: {kind: 'connected', message: 'Connected', productName: 'HW-75 Dynamic'},
        headAction: {kind: 'disconnect', label: 'Disconnect'},
        emptyVariant: undefined,
        canConnect: false,
      },
    },
    {
      facts: {
        ...baseFacts,
        status: 'connected' as const,
        hasDriver: true,
        hasSignal: true,
        hostReady: true,
        busy: true,
      },
      expected: {
        connected: true,
        activeSession: true,
        status: {kind: 'connected', message: 'Connected', productName: 'HW-75 Dynamic'},
        headAction: {kind: 'stop', label: 'Stop and disconnect'},
        emptyVariant: undefined,
        canConnect: false,
      },
    },
    {
      facts: {
        ...baseFacts,
        status: 'connected' as const,
        hasDriver: true,
        hasSignal: true,
        hostReady: false,
      },
      expected: {
        connected: false,
        activeSession: true,
        status: {kind: 'message', message: 'HW-75 Dynamic disconnected.'},
        headAction: {kind: 'cancel', label: 'Cancel'},
        emptyVariant: 'checking',
        canConnect: false,
      },
    },
    {
      facts: {...baseFacts, status: 'error' as const, error: 'Denied.'},
      expected: {
        connected: false,
        activeSession: false,
        status: {kind: 'message', message: 'HW-75 Dynamic disconnected.'},
        headAction: undefined,
        emptyVariant: 'disconnected',
        canConnect: true,
      },
    },
    {
      facts: {
        ...baseFacts,
        status: 'error' as const,
        available: false,
        error: 'Denied.',
      },
      expected: {
        connected: false,
        activeSession: false,
        status: {
          kind: 'message',
          message: 'WebHID requires Chrome or Edge on localhost or HTTPS.',
        },
        headAction: undefined,
        emptyVariant: 'disconnected',
        canConnect: false,
      },
    },
  ];

  for (const {facts, expected} of rows) {
    const view = describeDynamicConnection(facts);
    expect({
      connected: view.connected,
      activeSession: view.activeSession,
      status: view.status,
      headAction: view.headAction,
      emptyVariant: view.emptyState?.variant,
      canConnect: view.emptyState?.canConnect ?? false,
    }).toEqual(expected);
  }
});
