import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import styled from 'styled-components';
import type {OledModel, RgbDiagramModel} from 'src/utils/dynamic-module-view';
import type {DynamicTab} from 'src/utils/dynamic-session';
import moduleArt from './hw75-dynamic-module.svg?raw';

type CameraTarget = {x: number; y: number; w: number; h: number};

const CAMERAS: Record<DynamicTab, CameraTarget> = {
  eink: {x: 525, y: 500, w: 375, h: 555},
  rgb: {x: 500, y: 300, w: 420, h: 620},
  knob: {x: 422, y: 179, w: 280, h: 375},
  screen: {x: 571, y: 178, w: 280, h: 270},
  settings: {x: 571, y: 178, w: 380, h: 330},
  device: {x: 500, y: 400, w: 620, h: 765},
};

type AnnotationSpec = {
  text: string;
  left: [number, number];
  right: [number, number];
  prefer: 'left' | 'right';
  dy: -1 | 1;
  diag: number;
  run: number;
};

const ANNOTATIONS: Record<DynamicTab, AnnotationSpec[]> = {
  device: [
    {text: 'FOC KNOB', left: [385, 179], right: [521, 179], prefer: 'left', dy: -1, diag: 20, run: 34},
    {text: 'OLED', left: [526.5, 178], right: [615, 178], prefer: 'right', dy: -1, diag: 18, run: 10},
    {text: 'BUTTONS', left: [406.85, 290.07], right: [524.15, 290.07], prefer: 'left', dy: 1, diag: 20, run: 34},
    {text: 'SWD', left: [411.45, 341], right: [611.55, 341], prefer: 'left', dy: 1, diag: 34, run: 14},
    {text: 'INDICATOR', left: [533.35, 294.67], right: [591, 294.67], prefer: 'right', dy: 1, diag: 28, run: 72},
    {text: 'E-INK', left: [435, 514], right: [589, 514], prefer: 'right', dy: 1, diag: 24, run: 46},
  ],
  knob: [
    {text: 'FOC KNOB', left: [385, 179], right: [521, 179], prefer: 'left', dy: -1, diag: 26, run: 24},
  ],
  screen: [
    {text: 'OLED', left: [526.5, 178], right: [615, 178], prefer: 'right', dy: -1, diag: 28, run: 36},
  ],
  eink: [
    {text: 'E-INK', left: [435, 514], right: [589, 514], prefer: 'right', dy: -1, diag: 20, run: 26},
  ],
  rgb: [
    {text: 'FOC KNOB', left: [405, 238], right: [521, 238], prefer: 'left', dy: 1, diag: 18, run: 20},
    {text: 'BUTTONS', left: [406.85, 290.07], right: [524.15, 290.07], prefer: 'left', dy: 1, diag: 20, run: 30},
    {text: 'INDICATOR', left: [533.35, 294.67], right: [591, 294.67], prefer: 'right', dy: 1, diag: 16, run: 14},
  ],
  settings: [
    {text: 'OLED', left: [526.5, 178], right: [615, 178], prefer: 'right', dy: -1, diag: 32, run: 40},
    {text: 'BUTTONS', left: [406.85, 290.07], right: [524.15, 290.07], prefer: 'right', dy: 1, diag: 24, run: 32},
    {text: 'INDICATOR', left: [533.35, 294.67], right: [591, 294.67], prefer: 'right', dy: -1, diag: 36, run: 56},
  ],
};

const GLOW_SVG = `
  <defs>
    <clipPath id="dynamic-housing-clip">
      <rect x="411.45" y="71" width="200.1" height="632.5" rx="18" />
    </clipPath>
    <radialGradient id="dynamic-glow-grad">
      <stop offset="0%" class="dynamic-glow-stop-0" />
      <stop offset="45%" class="dynamic-glow-stop-1" />
      <stop offset="100%" class="dynamic-glow-stop-2" />
    </radialGradient>
  </defs>
  <g class="dynamic-glow-layer" clip-path="url(#dynamic-housing-clip)">
    <circle cx="442.5" cy="290.07" r="22" fill="url(#dynamic-glow-grad)" />
    <circle cx="489.65" cy="290.07" r="22" fill="url(#dynamic-glow-grad)" />
  </g>
`;

const BASE_SVG = moduleArt
  .replace(/<\?xml[^>]*\?>\s*/, '')
  .replace(/<style>[\s\S]*?<\/style>\s*/, '')
  .trim();

const ArtRoot = styled.div`
  position: relative;
  z-index: 1;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  visibility: hidden;
  container-type: inline-size;

  svg {
    display: block;
    width: 100%;
    height: 100%;
    overflow: hidden;
    --hw-line: var(--color_label-highlighted);
    --hw-line-soft: var(--color_label);
    --hw-surface: #ffffff;
    --hw-surface-shade: #eceef2;
    --hw-surface-deep: #dcdfe6;
    --hw-glass: #14161a;
    --hw-glass-line: #ffffff;
    --hw-accent: #ffffff;
    --hw-button: var(--color_button, var(--color_accent));
  }

  html[data-theme-mode='dark'] & svg {
    --hw-line: var(--color_accent);
    --hw-line-soft: var(--color_label);
    --hw-surface: color-mix(in srgb, var(--bg_control) 86%, #ffffff);
    --hw-surface-shade: var(--bg_control);
    --hw-surface-deep: color-mix(in srgb, var(--bg_control) 72%, #000000);
    --hw-glass-line: var(--color_label-highlighted);
    --hw-accent: var(--color_label-highlighted);
  }

  html[data-theme-mode='light'] & svg {
    --dynamic-ann-text: color-mix(in srgb, var(--color_accent) 40%, #14161a);
  }

  svg #module {
    transform-origin: 0 0;
    transform-box: view-box;
  }

  svg #annotations {
    display: none;
  }

  svg #dynamic-annotations {
    pointer-events: none;
  }
  svg .dynamic-ann-line {
    fill: none;
    stroke: var(--color_accent);
    stroke-width: 1.2;
    stroke-dasharray: 4 4;
  }
  svg .dynamic-ann-dot {
    fill: var(--color_accent);
  }
  svg .dynamic-ann-text {
    fill: var(--dynamic-ann-text, var(--color_label-highlighted));
    paint-order: stroke fill;
    stroke: var(--bg_menu);
    stroke-width: 3px;
    stroke-linejoin: round;
    font-family:
      'Microscan A', 'Share Tech Mono', ui-monospace, 'SFMono-Regular', Menlo,
      Consolas, monospace;
    font-weight: 700;
    letter-spacing: -0.02em;
    text-transform: uppercase;
  }
  svg #dynamic-glow {
    pointer-events: none;
    transition: opacity 220ms linear;
  }
  svg .dynamic-glow-layer {
    transform-box: view-box;
  }
  svg .dynamic-glow-stop-0 {
    stop-color: var(--dynamic-underglow, var(--color_accent));
    stop-opacity: 1;
  }
  svg .dynamic-glow-stop-1 {
    stop-color: var(--dynamic-underglow, var(--color_accent));
    stop-opacity: 0.55;
  }
  svg .dynamic-glow-stop-2 {
    stop-color: var(--dynamic-underglow, var(--color_accent));
    stop-opacity: 0;
  }
  svg .dynamic-glow-breathe {
    animation-name: dynamic-glow-breathe;
    animation-timing-function: ease-in-out;
    animation-iteration-count: infinite;
  }
  svg .dynamic-glow-spectrum {
    animation-name: dynamic-glow-spectrum;
    animation-timing-function: linear;
    animation-iteration-count: infinite;
  }
  svg .dynamic-glow-swirl {
    animation-name: dynamic-glow-swirl;
    animation-timing-function: linear;
    animation-iteration-count: infinite;
  }
  @keyframes dynamic-glow-breathe {
    0%,
    100% {
      filter: brightness(0.45);
    }
    50% {
      filter: brightness(1.4);
    }
  }
  @keyframes dynamic-glow-spectrum {
    to {
      filter: hue-rotate(360deg);
    }
  }
  @keyframes dynamic-glow-swirl {
    0% {
      filter: hue-rotate(0deg) brightness(0.6);
    }
    50% {
      filter: hue-rotate(180deg) brightness(1.3);
    }
    100% {
      filter: hue-rotate(360deg) brightness(0.6);
    }
  }
  svg .line {
    stroke: var(--hw-line);
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  svg .line-thin {
    stroke: var(--hw-line);
    stroke-width: 1.3;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  svg .line-soft {
    stroke: var(--hw-line-soft);
    stroke-width: 1.05;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  svg .surface {
    fill: var(--hw-surface);
  }
  svg .surface-shade {
    fill: var(--hw-surface-shade);
  }
  svg .surface-deep {
    fill: var(--hw-surface-deep);
  }
  svg .glass {
    fill: var(--hw-glass);
  }
  svg .glass-line {
    stroke: var(--hw-glass-line);
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  svg .accent {
    fill: var(--dynamic-indicator, var(--hw-accent));
  }
  svg .oled-pixel {
    fill: var(--hw-glass-line);
  }
  svg .oled-divider {
    stroke: var(--hw-glass-line);
    stroke-width: 0.75;
    opacity: 0.28;
  }
  svg #dynamic-oled-live,
  svg #dynamic-eink-live {
    transition: opacity 180ms ease;
  }
  svg #dynamic-oled-live .dynamic-oled-content {
    filter: blur(0.55px);
    opacity: 0.82;
  }
  svg .led {
    stroke: var(--hw-glass-line);
    stroke-width: 1.25;
  }
  svg #led-left,
  svg #led-right {
    fill: var(--dynamic-button, var(--hw-button));
    transition: fill 180ms ease;
  }
  svg #indicator .line-soft {
    stroke: var(--hw-glass-line);
    opacity: 0.55;
  }
  svg #eink-screen-content {
    display: none;
  }
  svg .eink-paper {
    fill: #ffffff;
    transition: fill 180ms ease;
  }
  &.dynamic-offline svg .eink-paper {
    fill: #b8bab5;
  }
  svg .eink-ink {
    stroke: #14161a;
  }
  svg .eink-ink-muted {
    stroke: #14161a;
    opacity: 0.65;
  }
  svg .eink-ink-fill {
    fill: #14161a;
    stroke: none;
  }
`;

export function computeZoom(cam: CameraTarget, width: number, height: number) {
  if (width <= 0 || height <= 0) return 1;
  const zoom = Math.min(width / cam.w, height / cam.h);
  return Math.min(6, Math.max(0.15, zoom));
}

function escapeXml(value: string) {
  return value.replace(/[<>&"']/g, (char) => {
    switch (char) {
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '&':
        return '&amp;';
      case '"':
        return '&quot;';
      default:
        return '&apos;';
    }
  });
}

const GLYPH_WIDTH_EM = 0.56;
const MAX_ANNOTATION_FONT = 13;
const MIN_ANNOTATION_FONT = 10.5;
const LINE_HEIGHT_EM = 1.16;

type AnnotationSide = 'left' | 'right';

function annotationTextWidth(text: string, fontSize: number) {
  return text.length * fontSize * GLYPH_WIDTH_EM + 1;
}

function wrapAnnotationText(text: string, fontSize: number, maxWidth: number) {
  if (annotationTextWidth(text, fontSize) <= maxWidth) return [text];
  const words = text.split(' ');
  if (words.length < 2) return [text];
  let best: string[] | null = null;
  let bestWidth = Infinity;
  for (let cut = 1; cut < words.length; cut++) {
    const lines = [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
    const widest = Math.max(
      ...lines.map((line) => annotationTextWidth(line, fontSize)),
    );
    if (widest <= maxWidth && widest < bestWidth) {
      best = lines;
      bestWidth = widest;
    }
  }
  if (best) return best;
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (!current || annotationTextWidth(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function buildAnnotations(
  specs: AnnotationSpec[],
  camera: CameraTarget,
  zoom: number,
  width: number,
  height: number,
) {
  if (width <= 0 || height <= 0) return '';
  const pad = Math.max(3, Math.min(8, width * 0.012));
  const baseFont = MAX_ANNOTATION_FONT;

  return specs
    .map((spec) => {
      const anchorPoint = (side: AnnotationSide) => {
        const [mx, my] = side === 'left' ? spec.left : spec.right;
        return {
          x: width / 2 + (mx - camera.x) * zoom,
          y: height / 2 + (my - camera.y) * zoom,
        };
      };
      const layout = (side: AnnotationSide, fontSize: number) => {
        const flow = fontSize / 10;
        const anchor = anchorPoint(side);
        const gap = 5 * flow;
        const minLead = 8 * flow;
        const available =
          side === 'right' ? width - pad - anchor.x : anchor.x - pad;
        const maxTextWidth = available - gap - minLead;
        const lines =
          maxTextWidth > 0
            ? wrapAnnotationText(spec.text, fontSize, maxTextWidth)
            : [spec.text];
        const textWidth = Math.max(
          ...lines.map((line) => annotationTextWidth(line, fontSize)),
        );
        const usable = available - textWidth - gap;
        const fullLead = (spec.diag + spec.run) * flow;
        const lead = Math.max(0, Math.min(fullLead, usable));
        return {
          side,
          fontSize,
          flow,
          anchor,
          gap,
          lines,
          usable,
          lead,
          fits: usable >= 0,
        };
      };

      let state = layout(spec.prefer, baseFont);
      if (!state.fits) {
        const otherSide: AnnotationSide =
          spec.prefer === 'left' ? 'right' : 'left';
        const other = layout(otherSide, baseFont);
        if (other.fits || other.usable > state.usable) {
          state = other;
        }
      }
      if (!state.fits) {
        for (
          let fontSize = baseFont - 0.5;
          fontSize >= MIN_ANNOTATION_FONT;
          fontSize -= 0.5
        ) {
          const left = layout('left', fontSize);
          const right = layout('right', fontSize);
          const best = left.usable >= right.usable ? left : right;
          if (best.fits) {
            state = best;
            break;
          }
          if (best.usable > state.usable) {
            state = best;
          }
        }
      }

      const {fontSize, flow, anchor, gap, lines, lead} = state;
      const dx = state.side === 'right' ? 1 : -1;
      const diag = Math.min(spec.diag * flow, lead);
      const lineHeight = fontSize * LINE_HEIGHT_EM;
      const firstBaselineFor = (dir: number) =>
        anchor.y +
        dir * diag +
        fontSize * 0.35 -
        ((lines.length - 1) * lineHeight) / 2;
      const topNeed = fontSize * 0.8;
      const bottomNeed = fontSize * 0.25;
      const fitsVertically = (first: number) =>
        first - topNeed >= pad &&
        first + (lines.length - 1) * lineHeight + bottomNeed <=
          height - pad;
      let firstBaseline = firstBaselineFor(spec.dy);
      if (!fitsVertically(firstBaseline)) {
        const flipped = firstBaselineFor(spec.dy === 1 ? -1 : 1);
        if (fitsVertically(flipped)) {
          firstBaseline = flipped;
        } else {
          const minFirst = pad + topNeed;
          const maxFirst =
            height -
            pad -
            bottomNeed -
            (lines.length - 1) * lineHeight;
          firstBaseline = Math.min(maxFirst, Math.max(minFirst, firstBaseline));
        }
      }
      const ey =
        firstBaseline +
        ((lines.length - 1) * lineHeight) / 2 -
        fontSize * 0.35;
      const verticalDiag = Math.abs(ey - anchor.y);
      const ex = anchor.x + dx * verticalDiag;
      const elbowX = ex + dx * Math.max(0, lead - verticalDiag);
      const textX = elbowX + dx * gap;
      const textAnchor = dx > 0 ? 'start' : 'end';
      const tspans = lines
        .map(
          (line, index) =>
            `<tspan x="${textX.toFixed(2)}" y="${(firstBaseline + index * lineHeight).toFixed(2)}">${escapeXml(line)}</tspan>`,
        )
        .join('');
      return `<polyline class="dynamic-ann-line" points="${anchor.x.toFixed(2)},${anchor.y.toFixed(2)} ${ex.toFixed(2)},${ey.toFixed(2)} ${elbowX.toFixed(2)},${ey.toFixed(2)}" /><circle class="dynamic-ann-dot" cx="${anchor.x.toFixed(2)}" cy="${anchor.y.toFixed(2)}" r="${(3.2 * flow).toFixed(2)}" /><text class="dynamic-ann-text" font-size="${fontSize.toFixed(2)}" text-anchor="${textAnchor}">${tspans}</text>`;
    })
    .join('');
}

function buildOledSvg(oled: OledModel) {
  if (oled.page === 0) {
    const slotSize = 134 / 4;
    const slotX = 543 + (46 - slotSize) / 2;
    const iconSize = 26;
    const bg = '#14161a';
    const fg = '#eef3fb';
    return oled.slots
      .map((slot) => {
        const top = 111 + slotSize * slot.index;
        const rect = slot.selected
          ? `<rect x="${slotX.toFixed(2)}" y="${top.toFixed(2)}" width="${slotSize.toFixed(2)}" height="${slotSize.toFixed(2)}" fill="${fg}"/>`
          : '';
        const baseline = top + slotSize / 2 + iconSize * 0.35;
        return `<g>${rect}<text x="566" y="${baseline.toFixed(2)}" text-anchor="middle" font-family="'HW75 Icons'" font-size="${iconSize}" fill="${slot.selected ? bg : fg}">${slot.icon}</text></g>`;
      })
      .join('');
  }
  if (oled.page === 1) {
    const heights = [26, 44, 70, 52, 34];
    const bottom = 220;
    const max = 84;
    const barWidth = 4.6;
    const gap = 3.4;
    const startX =
      566 - (heights.length * barWidth + (heights.length - 1) * gap) / 2;
    const bars = heights
      .map((height, index) => {
        const x = startX + index * (barWidth + gap);
        return `<rect x="${x.toFixed(2)}" y="${bottom - max}" width="${barWidth}" height="${max}" rx="1.4" fill="none" stroke="#515c70" stroke-width="1"/><rect x="${x.toFixed(2)}" y="${bottom - height}" width="${barWidth}" height="${height}" rx="1.4" fill="#eef3fb"/>`;
      })
      .join('');
    return `<g>${bars}<line x1="546" y1="${bottom - 82}" x2="586" y2="${bottom - 82}" stroke="#eef3fb" stroke-width="1" stroke-dasharray="3 2" opacity="0.7"/></g>`;
  }
  return `<g transform="translate(-6 -26)" fill="none" stroke="#eef3fb" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M 558 194 L 555 182 L 567 190 Z"/><path d="M 586 194 L 589 182 L 577 190 Z"/><circle cx="572" cy="210" r="20"/><circle cx="565" cy="206" r="2.2" fill="#eef3fb" stroke="none"/><circle cx="579" cy="206" r="2.2" fill="#eef3fb" stroke="none"/><path d="M 563 216 Q 572 224 581 216"/></g>`;
}

const CAMERA_TRANSITION_MS = 600;
const ANNOTATION_FADE_OUT_MS = 160;
const ANNOTATION_FADE_IN_MS = 260;
const ANNOTATION_FADE_IN_DELAY_MS =
  CAMERA_TRANSITION_MS - ANNOTATION_FADE_IN_MS - 40;

type Props = {
  connected: boolean;
  section: DynamicTab;
  oled: OledModel;
  rgb: RgbDiagramModel;
  previewUrl: string | undefined;
};

export function DynamicModuleDiagram({
  connected,
  section,
  oled,
  rgb,
  previewUrl,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const liveRef = useRef<SVGGElement | null>(null);
  const oledMarkupRef = useRef('');
  const annotationsRef = useRef<SVGGElement | null>(null);
  const glowRef = useRef<SVGGElement | null>(null);
  const renderedSectionRef = useRef<DynamicTab | null>(null);
  const renderedCameraRef = useRef<DynamicTab | null>(null);
  const annotationTimerRef = useRef<number | null>(null);
  const annotationFrameRef = useRef<number | null>(null);
  const [size, setSize] = useState({w: 0, h: 0});

  useLayoutEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    root.innerHTML = BASE_SVG;
    const svg = root.querySelector('svg');
    const module = root.querySelector('#module');
    const annotations = root.querySelector('#annotations');
    if (svg && module && annotations) {
      svg.setAttribute('preserveAspectRatio', 'none');
      const live = document.createElementNS(
        'http://www.w3.org/2000/svg',
        'g',
      );
      live.setAttribute('id', 'dynamic-live');
      module.insertBefore(live, annotations);
      liveRef.current = live;

      const annotationsGroup = document.createElementNS(
        'http://www.w3.org/2000/svg',
        'g',
      );
      annotationsGroup.setAttribute('id', 'dynamic-annotations');
      svg.appendChild(annotationsGroup);
      annotationsRef.current = annotationsGroup;

      const armor = root.querySelector('#button-armor');
      const indicatorGroup = root.querySelector('#indicator');
      if (armor && indicatorGroup) {
        const glowGroup = document.createElementNS(
          'http://www.w3.org/2000/svg',
          'g',
        );
        glowGroup.setAttribute('id', 'dynamic-glow');
        glowGroup.style.opacity = '0';
        glowGroup.innerHTML = GLOW_SVG;
        armor.after(glowGroup);
        glowRef.current = glowGroup;
      }
    }
    return () => {
      liveRef.current = null;
      annotationsRef.current = null;
      glowRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const update = () => {
      const rect = element.getBoundingClientRect();
      setSize((prev) =>
        Math.round(prev.w) === Math.round(rect.width) &&
        Math.round(prev.h) === Math.round(rect.height)
          ? prev
          : {w: rect.width, h: rect.height},
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const effectiveSection = connected ? section : 'device';
  const camera = CAMERAS[effectiveSection];

  useLayoutEffect(() => {
    const group = glowRef.current;
    if (!group) return;
    group.style.opacity = rgb.glowOpacity.toFixed(2);
    const layer = group.querySelector(
      '.dynamic-glow-layer',
    ) as SVGElement | null;
    if (layer) {
      layer.setAttribute('class', `dynamic-glow-layer ${rgb.glowClass}`.trim());
      layer.style.animationDuration = rgb.glowDuration;
    }
  }, [rgb.glowOpacity, rgb.glowClass, rgb.glowDuration]);

  useLayoutEffect(() => {
    const root = containerRef.current;
    if (!root || !size.w || !size.h) return;
    root
      .querySelector('svg')
      ?.setAttribute('viewBox', `0 0 ${size.w} ${size.h}`);
  }, [size.w, size.h]);

  useLayoutEffect(() => {
    const root = containerRef.current;
    const module = root?.querySelector('#module') as SVGGElement | null;
    if (!root || !module || !size.w || !size.h) return;
    const zoom = computeZoom(camera, size.w, size.h);
    const target = `translate(${(size.w / 2 - camera.x * zoom).toFixed(
      2,
    )}px, ${(size.h / 2 - camera.y * zoom).toFixed(2)}px) scale(${zoom.toFixed(4)})`;
    const previousSection = renderedCameraRef.current;
    const transition = `transform ${CAMERA_TRANSITION_MS}ms cubic-bezier(0.22, 0.82, 0.24, 1)`;
    const animateOnConnect =
      previousSection === null && connected && effectiveSection !== 'device';

    if (animateOnConnect) {
      const origin = CAMERAS.device;
      const originZoom = computeZoom(origin, size.w, size.h);
      module.style.transition = 'none';
      module.style.transform = `translate(${(size.w / 2 - origin.x * originZoom).toFixed(
        2,
      )}px, ${(size.h / 2 - origin.y * originZoom).toFixed(2)}px) scale(${originZoom.toFixed(4)})`;
      root.style.visibility = 'visible';
      void module.getBoundingClientRect();
      module.style.transition = transition;
      module.style.transform = target;
    } else {
      const cameraChanged =
        previousSection !== null && previousSection !== effectiveSection;
      module.style.transition = cameraChanged ? transition : 'none';
      module.style.transform = target;
      root.style.visibility = 'visible';
    }
    renderedCameraRef.current = effectiveSection;
  }, [camera, connected, effectiveSection, size.w, size.h]);

  useLayoutEffect(() => {
    const live = liveRef.current;
    if (!live) return;
    let group = live.querySelector<SVGGElement>('#dynamic-eink-live');
    if (!group) {
      group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      group.setAttribute('id', 'dynamic-eink-live');
      live.appendChild(group);
    }
    if (connected && previewUrl) {
      group.innerHTML = `<g clip-path="url(#eink-screen-clip)"><rect x="440" y="347" width="144" height="333" fill="#ffffff"/><image href="${previewUrl}" x="440" y="347" width="144" height="333" preserveAspectRatio="none" style="image-rendering: pixelated"/></g>`;
      group.style.opacity = '1';
    } else {
      group.style.opacity = '0';
    }
  }, [connected, previewUrl]);

  useLayoutEffect(() => {
    const live = liveRef.current;
    if (!live) return;
    let group = live.querySelector<SVGGElement>('#dynamic-oled-live');
    if (!group) {
      group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      group.setAttribute('id', 'dynamic-oled-live');
      live.appendChild(group);
    }
    if (connected) {
      oledMarkupRef.current = buildOledSvg(oled);
      group.innerHTML = `<g clip-path="url(#oled-screen-clip)"><rect x="543" y="111" width="46" height="134" fill="#14161a"/><g class="dynamic-oled-content">${oledMarkupRef.current}</g></g>`;
    } else if (!group.firstChild) {
      group.innerHTML = `<g clip-path="url(#oled-screen-clip)"><rect x="543" y="111" width="46" height="134" fill="#14161a"/><g class="dynamic-oled-content">${oledMarkupRef.current}</g></g>`;
    }
    group.style.opacity = connected ? '1' : '0';
  }, [connected, oled]);

  useLayoutEffect(() => {
    const group = annotationsRef.current;
    if (!group || !size.w || !size.h) return;
    const zoom = computeZoom(camera, size.w, size.h);
    const markup = buildAnnotations(
      ANNOTATIONS[effectiveSection],
      camera,
      zoom,
      size.w,
      size.h,
    );
    const previousSection = renderedSectionRef.current;
    renderedSectionRef.current = effectiveSection;

    const clearPending = () => {
      if (annotationTimerRef.current !== null) {
        window.clearTimeout(annotationTimerRef.current);
        annotationTimerRef.current = null;
      }
      if (annotationFrameRef.current !== null) {
        window.cancelAnimationFrame(annotationFrameRef.current);
        annotationFrameRef.current = null;
      }
    };
    const fadeIn = () => {
      group.innerHTML = markup;
      group.style.transition = 'none';
      group.style.opacity = '0';
      void group.getBoundingClientRect();
      annotationFrameRef.current = window.requestAnimationFrame(() => {
        annotationFrameRef.current = null;
        group.style.transition = `opacity ${ANNOTATION_FADE_IN_MS}ms ease`;
        group.style.opacity = '1';
      });
    };

    if (previousSection === null) {
      group.innerHTML = markup;
      group.style.transition = 'none';
      group.style.opacity = '1';
    } else if (previousSection !== effectiveSection) {
      group.style.transition = `opacity ${ANNOTATION_FADE_OUT_MS}ms ease`;
      group.style.opacity = '0';
      annotationTimerRef.current = window.setTimeout(() => {
        annotationTimerRef.current = null;
        fadeIn();
      }, ANNOTATION_FADE_IN_DELAY_MS);
    } else {
      group.innerHTML = markup;
      group.style.transition = 'none';
      group.style.opacity = '1';
    }

    return clearPending;
  }, [camera, effectiveSection, size.w, size.h]);

  return (
    <ArtRoot
      ref={containerRef}
      className={`dynamic-art${connected ? '' : ' dynamic-offline'}`}
      style={
        {
          '--dynamic-indicator': rgb.indicatorFill,
          '--dynamic-underglow': rgb.underglowColor,
          '--dynamic-button': rgb.buttonFill,
        } as CSSProperties
      }
    />
  );
}
