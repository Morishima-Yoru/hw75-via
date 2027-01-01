import {expect, test} from 'bun:test';
import {
  DYNAMIC_FAILURE_MESSAGES,
  DynamicFailure,
  dynamicFailure,
  INVALID_REPLY,
  isDynamicFailure,
} from '../src/utils/dynamic-failure';
import {parseFields, replyBuffer, textField} from '../src/utils/zmkx-wire';

function thrown(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('Expected action to throw.');
}

test('typed failures carry a code and English fallback message', () => {
  const failure = new DynamicFailure('disconnected');

  expect(failure).toBeInstanceOf(Error);
  expect(failure).toBeInstanceOf(DynamicFailure);
  expect(failure.name).toBe('DynamicFailure');
  expect(failure.code).toBe('disconnected');
  expect(failure.message).toBe('HW-75 Dynamic disconnected.');
  expect(isDynamicFailure(failure)).toBe(true);
  expect(isDynamicFailure(new Error('HW-75 Dynamic disconnected.'))).toBe(
    false,
  );

  const custom = dynamicFailure(
    'unsupportedFeature',
    'HW-75 Dynamic does not support Knob.',
  );
  expect(custom).toBeInstanceOf(DynamicFailure);
  expect(custom.code).toBe('unsupportedFeature');
  expect(custom.message).toBe('HW-75 Dynamic does not support Knob.');
});

test('wire invalid replies throw typed failures with the existing message', () => {
  expect(INVALID_REPLY).toBe(DYNAMIC_FAILURE_MESSAGES.invalidReply);

  const parseError = thrown(() => parseFields(Uint8Array.of(0)));
  expect(parseError).toBeInstanceOf(DynamicFailure);
  expect((parseError as DynamicFailure).code).toBe('invalidReply');
  expect((parseError as DynamicFailure).message).toBe(INVALID_REPLY);

  const append = replyBuffer();
  const frameError = thrown(() => append(new DataView(new ArrayBuffer(4))));
  expect(frameError).toBeInstanceOf(DynamicFailure);
  expect((frameError as DynamicFailure).code).toBe('invalidReply');
  expect((frameError as DynamicFailure).message).toBe(INVALID_REPLY);

  const textError = thrown(() =>
    textField([{id: 1, wire: 2, value: Uint8Array.of(0xff)}], 1, true),
  );
  expect(textError).toBeInstanceOf(DynamicFailure);
  expect((textError as DynamicFailure).code).toBe('invalidReply');
  expect((textError as DynamicFailure).message).toBe(INVALID_REPLY);
});

test('failure messages preserve the existing user-facing English contract', () => {
  expect(DYNAMIC_FAILURE_MESSAGES).toMatchObject({
    noDeviceSelected: 'No device selected.',
    selectDevice: 'Select one available HW-75 Dynamic in normal mode.',
    disconnected: 'HW-75 Dynamic disconnected.',
    timedOut: 'HW-75 Dynamic timed out.',
    invalidInterface: 'Invalid HW-75 Dynamic interface.',
    invalidReply: 'Invalid reply from HW-75 Dynamic.',
    transferStopped:
      'Transfer stopped. Unplug and reconnect the module before retrying.',
    webHidFailed: 'WebHID failed. Check permission and reconnect the module.',
  });
});
