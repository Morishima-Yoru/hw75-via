export type ColorPopoverRect = {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
};

export type ColorPopoverSide = 'left' | 'right' | 'above' | 'below';

export type ColorPopoverPlacement = {
  readonly left: number;
  readonly top: number;
  readonly side: ColorPopoverSide;
};

const MARGIN = 8;
const GAP = 12;

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

export function placeColorPopover(
  anchor: ColorPopoverRect,
  size: Pick<ColorPopoverRect, 'width' | 'height'>,
  bounds: ColorPopoverRect,
): ColorPopoverPlacement {
  const minX = bounds.left + MARGIN;
  const maxX = bounds.left + bounds.width - MARGIN - size.width;
  const minY = bounds.top + MARGIN;
  const maxY = bounds.top + bounds.height - MARGIN - size.height;
  const anchorCenterY = anchor.top + anchor.height / 2;
  const centeredTop = clamp(anchorCenterY - size.height / 2, minY, maxY);

  const left = anchor.left - GAP - size.width;
  if (left >= minX) {
    return {
      left: clamp(left, minX, maxX),
      top: centeredTop,
      side: 'left',
    };
  }

  const right = anchor.left + anchor.width + GAP;
  if (right <= maxX) {
    return {
      left: right,
      top: centeredTop,
      side: 'right',
    };
  }

  const centeredLeft = clamp(
    anchor.left + anchor.width / 2 - size.width / 2,
    minX,
    maxX,
  );
  const below = anchor.top + anchor.height + GAP;
  if (below <= maxY) {
    return {left: centeredLeft, top: below, side: 'below'};
  }

  const above = anchor.top - GAP - size.height;
  if (above >= minY) {
    return {left: centeredLeft, top: above, side: 'above'};
  }

  const belowSpace = bounds.top + bounds.height - (anchor.top + anchor.height);
  const aboveSpace = anchor.top - bounds.top;
  return belowSpace >= aboveSpace
    ? {left: centeredLeft, top: clamp(below, minY, maxY), side: 'below'}
    : {left: centeredLeft, top: clamp(above, minY, maxY), side: 'above'};
}
