import {expect, test} from 'bun:test';
import {
  DYNAMIC_ERROR_MESSAGES,
  DYNAMIC_FAILURE_MESSAGES,
  DynamicFailure,
  SESSION_ERROR_CODES,
  classifyDynamicFailure,
  dynamicErrorMessage,
  dynamicFailureMessage,
  isDynamicFailure,
  type DynamicErrorCode,
} from '../src/utils/dynamic-failure';
import {imageCodec} from '../src/utils/zmkx-image-codec';
import {parseFields, replyBuffer, textField} from '../src/utils/zmkx-wire';
import {pbUint, replyBody} from './zmkx-test-helpers';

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

  const custom = new DynamicFailure(
    'unsupportedFeature',
    'HW-75 Dynamic does not support Knob.',
  );
  expect(custom).toBeInstanceOf(DynamicFailure);
  expect(custom.code).toBe('unsupportedFeature');
  expect(custom.message).toBe('HW-75 Dynamic does not support Knob.');
});

test('wire invalid replies throw typed failures with the existing message', () => {
  const parseError = thrown(() => parseFields(Uint8Array.of(0)));
  expect(parseError).toBeInstanceOf(DynamicFailure);
  expect((parseError as DynamicFailure).code).toBe('invalidReply');
  expect((parseError as DynamicFailure).message).toBe(
    DYNAMIC_FAILURE_MESSAGES.invalidReply,
  );

  const append = replyBuffer();
  const frameError = thrown(() => append(new DataView(new ArrayBuffer(4))));
  expect(frameError).toBeInstanceOf(DynamicFailure);
  expect((frameError as DynamicFailure).code).toBe('invalidReply');
  expect((frameError as DynamicFailure).message).toBe(
    DYNAMIC_FAILURE_MESSAGES.invalidReply,
  );

  const textError = thrown(() =>
    textField([{id: 1, wire: 2, value: Uint8Array.of(0xff)}], 1, true),
  );
  expect(textError).toBeInstanceOf(TypeError);
});

test('image reply mismatches throw typed failures with the existing message', () => {
  const body = new Uint8Array(replyBody(7, 7, pbUint(1, 2)));
  const error = thrown(() => imageCodec.checkReply(body, 1));

  expect(error).toBeInstanceOf(DynamicFailure);
  expect((error as DynamicFailure).code).toBe('invalidReply');
  expect((error as DynamicFailure).message).toBe('The image ID did not match.');
});

test('product errors carry user-facing text and runtime errors use the fallback', () => {
  expect(dynamicFailureMessage(new Error('plain'), 'fallback')).toBe('plain');
  expect(
    dynamicFailureMessage(new DynamicFailure('disconnected'), 'fallback'),
  ).toBe('HW-75 Dynamic disconnected.');
  expect(
    dynamicFailureMessage(
      new DynamicFailure('unsupportedFeature', 'Custom message.'),
      'fallback',
    ),
  ).toBe('Custom message.');
  expect(dynamicFailureMessage(new TypeError('typed'), 'fallback')).toBe(
    'fallback',
  );
  expect(
    dynamicFailureMessage(
      new DOMException('aborted', 'AbortError'),
      'fallback',
    ),
  ).toBe('fallback');
  expect(
    dynamicFailureMessage({name: 'Error', message: 'fake'}, 'fallback'),
  ).toBe('fallback');
  expect(dynamicFailureMessage('boom', 'fallback')).toBe('fallback');
  expect(dynamicFailureMessage(undefined, 'fallback')).toBe('fallback');
});

test('classifies typed failures by code without matching messages', () => {
  expect(
    classifyDynamicFailure(new DOMException('cancelled', 'AbortError')),
  ).toBeUndefined();
  expect(
    classifyDynamicFailure(new DOMException('missing', 'NotFoundError')),
  ).toEqual({code: 'noDeviceSelected'});
  expect(dynamicErrorMessage({code: 'noDeviceSelected'})).toBe(
    'No device selected.',
  );
  expect(classifyDynamicFailure(new DynamicFailure('disconnected'))).toEqual({
    code: 'disconnected',
  });
  expect(
    classifyDynamicFailure(new Error('HW-75 Dynamic disconnected.')),
  ).toEqual({message: 'HW-75 Dynamic disconnected.'});
  expect(classifyDynamicFailure(new Error('custom failure'))).toEqual({
    message: 'custom failure',
  });
  expect(
    classifyDynamicFailure(new DOMException('denied', 'NotAllowedError')),
  ).toEqual({code: 'webHidFailed'});
  expect(classifyDynamicFailure({name: 'Error', message: 42})).toEqual({
    code: 'webHidFailed',
  });
  expect(classifyDynamicFailure('boom')).toEqual({code: 'webHidFailed'});
  expect(classifyDynamicFailure(undefined)).toEqual({code: 'webHidFailed'});
});

test('classifies every session failure code through the vocabulary', () => {
  for (const code of SESSION_ERROR_CODES) {
    const failure = new DynamicFailure(code);
    expect(classifyDynamicFailure(failure)).toEqual({code});
    expect(failure.message).toBe(DYNAMIC_FAILURE_MESSAGES[code]);
    expect(dynamicErrorMessage({code})).toBe(DYNAMIC_FAILURE_MESSAGES[code]);
  }
});

test('session failure vocabulary excludes the feature failure code', () => {
  const sessionCodes = Object.keys(DYNAMIC_FAILURE_MESSAGES).filter(
    (code) => code !== 'unsupportedFeature',
  );
  expect([...SESSION_ERROR_CODES]).toEqual([
    'noDeviceSelected',
    'selectDevice',
    'disconnected',
    'timedOut',
    'invalidInterface',
    'invalidReply',
    'transferStopped',
    'webHidFailed',
  ]);
  expect([...SESSION_ERROR_CODES]).toEqual(sessionCodes);
  expect(Object.keys(DYNAMIC_ERROR_MESSAGES)).toEqual(sessionCodes);
  for (const code of sessionCodes) {
    const key = code as DynamicErrorCode;
    expect(DYNAMIC_ERROR_MESSAGES[key]).toBe(DYNAMIC_FAILURE_MESSAGES[key]);
  }
});

test('feature failures preserve custom and default messages', () => {
  const custom = classifyDynamicFailure(
    new DynamicFailure(
      'unsupportedFeature',
      'HW-75 Dynamic does not support Knob.',
    ),
  );
  expect(custom).toEqual({message: 'HW-75 Dynamic does not support Knob.'});
  expect(dynamicErrorMessage(custom!)).toBe(
    'HW-75 Dynamic does not support Knob.',
  );

  const fallback = classifyDynamicFailure(
    new DynamicFailure('unsupportedFeature'),
  );
  expect(fallback).toEqual({
    message: DYNAMIC_FAILURE_MESSAGES.unsupportedFeature,
  });
  expect(dynamicErrorMessage(fallback!)).toBe(
    DYNAMIC_FAILURE_MESSAGES.unsupportedFeature,
  );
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
