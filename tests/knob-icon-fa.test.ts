import {expect, test} from 'bun:test';
import {faCircle, faPlus} from '@fortawesome/free-solid-svg-icons';
import {KNOB_ICONS} from '../src/utils/knob-icons';
import {knobIconFa} from '../src/utils/knob-icon-fa';

test('maps every firmware knob icon to a Font Awesome definition', () => {
  for (const icon of KNOB_ICONS) {
    const definition = knobIconFa(icon.codepoint);
    expect(definition).toBeDefined();
    expect(definition.iconName.length).toBeGreaterThan(0);
  }
});

test('maps known labels and falls back for unknown codepoints', () => {
  const add = KNOB_ICONS.find((icon) => icon.label === 'Add');
  expect(add).toBeDefined();
  expect(knobIconFa(add?.codepoint).iconName).toBe(faPlus.iconName);
  expect(knobIconFa(undefined).iconName).toBe(faCircle.iconName);
  expect(knobIconFa(0xffff).iconName).toBe(faCircle.iconName);
});
