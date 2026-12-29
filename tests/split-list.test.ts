import {expect, test} from 'bun:test';
import {moveSplitListItem} from '../src/utils/split-list';

type Item = {id: number; name: string};

const items: Item[] = [
  {id: 1, name: 'one'},
  {id: 2, name: 'two'},
  {id: 3, name: 'three'},
  {id: 4, name: 'four'},
];

const getId = (item: Item) => item.id;
const state = {
  enabled: items.slice(0, 3),
  disabled: items.slice(3),
};

test('moves an enabled item before or after another enabled item', () => {
  const before = moveSplitListItem(state, getId, 3, {
    list: 'enabled',
    targetKey: 1,
    after: false,
  });
  expect(before?.enabled.map(getId)).toEqual([3, 1, 2]);
  expect(before?.disabled.map(getId)).toEqual([4]);

  const after = moveSplitListItem(state, getId, 1, {
    list: 'enabled',
    targetKey: 2,
    after: true,
  });
  expect(after?.enabled.map(getId)).toEqual([2, 1, 3]);
});

test('enables a disabled item and preserves the remaining disabled order', () => {
  const next = moveSplitListItem(state, getId, 4, {
    list: 'enabled',
    targetKey: 2,
    after: false,
  });

  expect(next?.enabled.map(getId)).toEqual([1, 4, 2, 3]);
  expect(next?.disabled).toEqual([]);
});

test('disables an enabled item unless minEnabled would be violated', () => {
  const next = moveSplitListItem(state, getId, 2, {list: 'disabled'});
  expect(next?.enabled.map(getId)).toEqual([1, 3]);
  expect(next?.disabled.map(getId)).toEqual([4, 2]);

  const blocked = moveSplitListItem(
    {...state, enabled: [items[0]], disabled: items.slice(1)},
    getId,
    1,
    {list: 'disabled'},
    {minEnabled: 1},
  );
  expect(blocked).toBeNull();
});

test('treats same-item, already-disabled, and missing targets as no-ops', () => {
  expect(
    moveSplitListItem(state, getId, 2, {
      list: 'enabled',
      targetKey: 2,
      after: true,
    }),
  ).toBeNull();
  expect(moveSplitListItem(state, getId, 4, {list: 'disabled'})).toBeNull();
  expect(moveSplitListItem(state, getId, 99, {list: 'disabled'})).toBeNull();
});

test('appends to the end when the enabled column is the target', () => {
  const fromEnabled = moveSplitListItem({...state, disabled: []}, getId, 1, {
    list: 'enabled',
    targetKey: null,
    after: true,
  });
  expect(fromEnabled?.enabled.map(getId)).toEqual([2, 3, 1]);

  const fromDisabled = moveSplitListItem(state, getId, 4, {
    list: 'enabled',
    targetKey: null,
    after: true,
  });
  expect(fromDisabled?.enabled.map(getId)).toEqual([1, 2, 3, 4]);
});
