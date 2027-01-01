import type {ResourceSnapshot} from './dynamic-resource';

export type ResourceView<T> =
  | {
      readonly phase: 'loading';
      readonly value: undefined;
      readonly error: string;
    }
  | {
      readonly phase: 'unavailable';
      readonly value: undefined;
      readonly error: string;
    }
  | {
      readonly phase: 'failed';
      readonly value: undefined;
      readonly error: string;
    }
  | {
      readonly phase: 'ready';
      readonly value: T;
      readonly error: string;
    };

export function resourceView<T>(
  snapshot: ResourceSnapshot<T>,
): ResourceView<T> {
  const {value, loading, error} = snapshot;
  if (value !== undefined) {
    return {phase: 'ready', value, error};
  }
  if (loading) {
    return {phase: 'loading', value: undefined, error};
  }
  if (error) {
    return {phase: 'failed', value: undefined, error};
  }
  return {phase: 'unavailable', value: undefined, error};
}
