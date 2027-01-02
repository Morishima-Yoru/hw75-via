import {useCallback, useLayoutEffect, useRef, useState} from 'react';
import styled from 'styled-components';
import {placeColorPopover} from 'src/utils/dynamic-color-popover';
import {ColorPicker} from '../inputs/color-picker';

const PickerSlot = styled.div<{$disabled: boolean}>`
  opacity: ${({$disabled}) => ($disabled ? 0.45 : 1)};
  pointer-events: ${({$disabled}) => ($disabled ? 'none' : 'auto')};

  [data-dynamic-color-popup='true']::after {
    display: none;
  }
`;

type Props = {
  color: {hue: number; sat: number};
  setColor: (hue: number, sat: number) => void;
  disabled?: boolean;
};

function visibleBounds(scroll: HTMLElement | null, fallback: HTMLElement) {
  const area = (scroll ?? fallback).getBoundingClientRect();
  const left = Math.max(0, area.left);
  const top = Math.max(0, area.top);
  const right = Math.min(window.innerWidth, area.right);
  const bottom = Math.min(window.innerHeight, area.bottom);
  if (right <= left || bottom <= top) {
    return {
      left: 0,
      top: 0,
      width: window.innerWidth,
      height: window.innerHeight,
    };
  }
  return {
    left,
    top,
    width: right - left,
    height: bottom - top,
  };
}

export function DynamicColorPicker({color, setColor, disabled = false}: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);

  const positionPopup = useCallback(() => {
    const host = hostRef.current;
    if (!host) return;
    const picker = host.firstElementChild;
    const anchor = picker?.firstElementChild as HTMLElement | null;
    const popup = picker?.children[1] as HTMLElement | null;
    if (!anchor || !popup) return;

    popup.dataset.dynamicColorPopup = 'true';
    popup.style.position = 'fixed';
    popup.style.left = '0px';
    popup.style.top = '0px';
    popup.style.right = 'auto';
    popup.style.bottom = 'auto';
    popup.style.transform = 'none';
    popup.style.zIndex = '80';
    popup.style.visibility = 'hidden';

    // Measure relative to the actual fixed containing block (which may be an ancestor).
    const origin = popup.getBoundingClientRect();
    const scroll = host.closest<HTMLElement>('[data-dynamic-controls-scroll]');
    const anchorRect = anchor.getBoundingClientRect();
    const placement = placeColorPopover(
      {
        left: anchorRect.left,
        top: anchorRect.top,
        width: anchorRect.width,
        height: anchorRect.height,
      },
      {width: origin.width, height: origin.height},
      visibleBounds(scroll, host),
    );
    popup.style.left = `${placement.left - origin.left}px`;
    popup.style.top = `${placement.top - origin.top}px`;
    popup.style.visibility = 'visible';
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    positionPopup();
    const host = hostRef.current;
    const scroll = host?.closest<HTMLElement>('[data-dynamic-controls-scroll]');
    const update = () => positionPopup();
    window.addEventListener('resize', update);
    scroll?.addEventListener('scroll', update, {passive: true});
    return () => {
      window.removeEventListener('resize', update);
      scroll?.removeEventListener('scroll', update);
    };
  }, [open, positionPopup]);

  return (
    <PickerSlot ref={hostRef} $disabled={disabled}>
      <ColorPicker
        color={color}
        setColor={setColor}
        onOpen={() => setOpen(true)}
        onClose={() => setOpen(false)}
      />
    </PickerSlot>
  );
}
