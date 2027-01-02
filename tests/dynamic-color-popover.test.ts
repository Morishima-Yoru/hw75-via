import {expect, test} from 'bun:test';
import {placeColorPopover} from '../src/utils/dynamic-color-popover';

const POPUP = {width: 188, height: 252};

function rect(left: number, top: number, width: number, height: number) {
  return {left, top, width, height};
}

test('places the popover left of a right-aligned color swatch', () => {
  const placement = placeColorPopover(
    rect(626, 322, 33, 33),
    POPUP,
    rect(157, 135, 522, 730),
  );
  expect(placement).toEqual({left: 426, top: 212.5, side: 'left'});
});

test('places the popover right of a left-aligned swatch when narrow', () => {
  const placement = placeColorPopover(
    rect(177, 322, 33, 33),
    POPUP,
    rect(157, 135, 340, 730),
  );
  expect(placement).toEqual({left: 222, top: 212.5, side: 'right'});
});

test('falls back below or above when no side has room', () => {
  const below = placeColorPopover(
    rect(86, 200, 33, 33),
    POPUP,
    rect(0, 100, 220, 600),
  );
  expect(below).toEqual({left: 8.5, top: 245, side: 'below'});

  const above = placeColorPopover(
    rect(86, 500, 33, 33),
    POPUP,
    rect(0, 100, 220, 600),
  );
  expect(above).toEqual({left: 8.5, top: 236, side: 'above'});
});

test('clamps the popover inside the visible scroll area', () => {
  const placement = placeColorPopover(
    rect(626, 310, 33, 33),
    POPUP,
    rect(157, 135, 522, 300),
  );
  expect(placement.side).toBe('left');
  expect(placement.left).toBe(426);
  expect(placement.top).toBe(175);
  expect(placement.top + POPUP.height).toBeLessThanOrEqual(135 + 300 - 8);
});
