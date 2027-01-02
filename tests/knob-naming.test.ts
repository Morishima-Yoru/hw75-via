import {expect, test} from 'bun:test';
import {
  checkKnobLayerName,
  commitKnobLayerName,
  createKnobLayerNameDraft,
  editKnobLayerName,
  knobLayerDisplayName,
  revertKnobLayerName,
} from '../src/utils/knob-naming';
import type {KnobPref} from '../src/utils/zmkx';

const fullPref: KnobPref = {
  layerId: 7,
  layerName: 'Media',
  icon: 0xf1ae,
  active: false,
  mode: 2,
  ppr: 24,
  torqueLimit: 0.5,
  disabled: true,
  keyUp: 0x06,
  keyDown: 0x07,
  kind: 1,
};

test('displays trimmed layer names and localized fallbacks', () => {
  const labels = {keybind: 'Keybind'};
  expect(
    knobLayerDisplayName({layerId: 0, layerName: '  Media  '}, labels),
  ).toBe('Media');
  expect(knobLayerDisplayName({layerId: 3, layerName: 'Scroll'}, labels)).toBe(
    'Scroll',
  );
  expect(knobLayerDisplayName({layerId: 0}, labels)).toBe('Keybind');
  expect(knobLayerDisplayName({layerId: 0, layerName: '   '}, labels)).toBe(
    'Keybind',
  );
  expect(knobLayerDisplayName({layerId: 1, layerName: ''}, labels)).toBe(
    'Keybind 2',
  );
  expect(knobLayerDisplayName({layerId: 2}, labels)).toBe('Keybind 3');
});

test('validates trimmed knob layer name byte length', () => {
  expect(checkKnobLayerName('')).toEqual({name: '', bytes: 0, error: 'empty'});
  expect(checkKnobLayerName('   ')).toEqual({
    name: '',
    bytes: 0,
    error: 'empty',
  });
  expect(checkKnobLayerName('  Foo  ')).toEqual({
    name: 'Foo',
    bytes: 3,
    error: null,
  });
  expect(checkKnobLayerName('a'.repeat(31))).toEqual({
    name: 'a'.repeat(31),
    bytes: 31,
    error: null,
  });
  expect(checkKnobLayerName('a'.repeat(32)).error).toBe('too-long');
  expect(checkKnobLayerName('鍵'.repeat(10) + 'a')).toMatchObject({
    bytes: 31,
    error: null,
  });
  expect(checkKnobLayerName('鍵'.repeat(11))).toMatchObject({
    bytes: 33,
    error: 'too-long',
  });
});

test('typing exposes only too-long inline errors and live byte count', () => {
  const initial = createKnobLayerNameDraft(fullPref);
  expect(initial).toEqual({draft: 'Media', bytes: 5, error: null});

  const empty = editKnobLayerName('');
  expect(empty).toEqual({draft: '', bytes: 0, error: null});

  const whitespace = editKnobLayerName('   ');
  expect(whitespace).toEqual({draft: '   ', bytes: 0, error: null});

  const maxed = editKnobLayerName('鍵'.repeat(10) + 'a');
  expect(maxed).toEqual({
    draft: '鍵'.repeat(10) + 'a',
    bytes: 31,
    error: null,
  });

  const tooLong = editKnobLayerName('鍵'.repeat(11));
  expect(tooLong).toMatchObject({bytes: 33, error: 'too-long'});

  const cleared = editKnobLayerName('Valid');
  expect(cleared).toEqual({draft: 'Valid', bytes: 5, error: null});
});

test('committing an empty or whitespace-only name reports empty error', () => {
  const pref = {...fullPref, layerName: 'Media'};
  for (const value of ['', '   ']) {
    const draft = editKnobLayerName(value);
    const result = commitKnobLayerName(draft, pref);
    expect(result.status).toBe('invalid');
    expect(result.patch).toBeNull();
    expect(result.immediate).toBe(false);
    expect(result.state.error).toBe('empty');
    expect(result.state.draft).toBe(value);
  }
});

test('committing a too-long name reports too-long error without a patch', () => {
  const draft = editKnobLayerName('a'.repeat(32));
  const result = commitKnobLayerName(draft, fullPref);
  expect(result.status).toBe('invalid');
  expect(result.patch).toBeNull();
  expect(result.immediate).toBe(false);
  expect(result.state.error).toBe('too-long');
  expect(result.state.bytes).toBe(32);
});

test('committing a changed valid name emits an immediate active layer patch', () => {
  const draft = editKnobLayerName('  Gaming  ');
  const result = commitKnobLayerName(draft, fullPref);
  expect(result.status).toBe('saved');
  expect(result.immediate).toBe(true);
  expect(result.patch).toEqual({layerId: 7, active: true, layerName: 'Gaming'});
  if (result.patch) {
    expect(Object.keys(result.patch).sort()).toEqual(
      ['active', 'layerId', 'layerName'].sort(),
    );
  }
  expect(result.state).toEqual({draft: 'Gaming', bytes: 6, error: null});
});

test('committing a name on an inactive pref can preserve Customize off', () => {
  const result = commitKnobLayerName(
    editKnobLayerName('Gaming'),
    fullPref,
    true,
  );
  expect(result.status).toBe('saved');
  expect(result.patch).toEqual({
    layerId: 7,
    active: false,
    layerName: 'Gaming',
  });
});

test('committing the unchanged or whitespace-padded name is a no-op', () => {
  for (const value of ['Media', '  Media  ']) {
    const draft = editKnobLayerName(value);
    const result = commitKnobLayerName(draft, fullPref);
    expect(result.status).toBe('unchanged');
    expect(result.patch).toBeNull();
    expect(result.immediate).toBe(false);
    expect(result.state).toEqual({draft: 'Media', bytes: 5, error: null});
  }
});

test('reverting restores the saved name and clears the error', () => {
  const errored = commitKnobLayerName(editKnobLayerName(''), fullPref).state;
  expect(errored.error).toBe('empty');

  expect(revertKnobLayerName(fullPref)).toEqual({
    draft: 'Media',
    bytes: 5,
    error: null,
  });
});

test('resets the draft when the selected pref changes', () => {
  const next = {...fullPref, layerId: 8, layerName: 'Scroll'};
  expect(createKnobLayerNameDraft(next)).toEqual({
    draft: 'Scroll',
    bytes: 6,
    error: null,
  });
  expect(createKnobLayerNameDraft({...fullPref, layerName: undefined})).toEqual(
    {
      draft: '',
      bytes: 0,
      error: null,
    },
  );
});
