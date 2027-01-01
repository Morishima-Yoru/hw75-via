import {expect, test} from 'bun:test';
import {resourceView} from '../src/utils/resource-view';

test('reports ready when a value is present', () => {
  expect(resourceView({value: 'config', loading: false, error: ''})).toEqual({
    phase: 'ready',
    value: 'config',
    error: '',
  });
});

test('keeps a stale error when a value is present', () => {
  expect(
    resourceView({value: 'config', loading: false, error: 'stale failure'}),
  ).toEqual({
    phase: 'ready',
    value: 'config',
    error: 'stale failure',
  });
});

test('reports ready while a value exists even during a reload', () => {
  expect(
    resourceView({value: 'config', loading: true, error: 'stale failure'}),
  ).toEqual({
    phase: 'ready',
    value: 'config',
    error: 'stale failure',
  });
});

test('reports loading while an error is present and no value exists', () => {
  expect(
    resourceView({value: undefined, loading: true, error: 'previous failure'}),
  ).toEqual({
    phase: 'loading',
    value: undefined,
    error: 'previous failure',
  });
});

test('reports failed when idle without a value and with a non-empty error', () => {
  expect(
    resourceView({value: undefined, loading: false, error: 'load failed'}),
  ).toEqual({
    phase: 'failed',
    value: undefined,
    error: 'load failed',
  });
});

test('reports unavailable when idle without a value and without an error', () => {
  expect(
    resourceView({value: undefined, loading: false, error: ''}),
  ).toEqual({
    phase: 'unavailable',
    value: undefined,
    error: '',
  });
});

test('never classifies an empty error as failed', () => {
  expect(resourceView({value: undefined, loading: false, error: ''}).phase).toBe(
    'unavailable',
  );
  expect(resourceView({value: undefined, loading: true, error: ''}).phase).toBe(
    'loading',
  );
});
