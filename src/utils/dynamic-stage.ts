import type {OledModel} from './dynamic-module-view';
import type {DynamicTab} from './dynamic-sections';

export type StageCamera = {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
};

export function computeZoom(
  cam: StageCamera,
  width: number,
  height: number,
): number {
  if (width <= 0 || height <= 0) return 1;
  const zoom = Math.min(width / cam.w, height / cam.h);
  return Math.min(6, Math.max(0.15, zoom));
}

export type StageTransform = {
  readonly zoom: number;
  readonly x: number;
  readonly y: number;
  readonly transform: string;
};

export function buildCameraTransform(
  camera: StageCamera,
  width: number,
  height: number,
): StageTransform {
  const zoom = computeZoom(camera, width, height);
  const x = width / 2 - camera.x * zoom;
  const y = height / 2 - camera.y * zoom;
  return {
    zoom,
    x,
    y,
    transform: `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${zoom.toFixed(4)})`,
  };
}

export type StagePoint = readonly [number, number];
export type StageEdges = {
  readonly left: StagePoint;
  readonly right: StagePoint;
};

export const STAGE_ANCHORS = {
  focKnob: {left: [385, 179], right: [521, 179]},
  focKnobRgb: {left: [405, 238], right: [521, 238]},
  oled: {left: [526.5, 178], right: [615, 178]},
  buttons: {left: [406.85, 290.07], right: [524.15, 290.07]},
  swd: {left: [411.45, 341], right: [611.55, 341]},
  indicator: {left: [533.35, 294.67], right: [591, 294.67]},
  eink: {left: [435, 514], right: [589, 514]},
} as const satisfies Record<string, StageEdges>;

export type StageAnchorName = keyof typeof STAGE_ANCHORS;

export const STAGE_ART = {
  housingClip: {x: 411.45, y: 71, width: 200.1, height: 632.5, rx: 18},
  oledScreen: {x: 543, y: 111, width: 46, height: 134},
  einkScreen: {x: 440, y: 347, width: 144, height: 333},
  buttonLeds: {
    left: {x: 442.5, y: 290.07},
    right: {x: 489.65, y: 290.07},
  },
  glowRadius: 22,
} as const;

export const STAGE_CAMERAS: Record<DynamicTab, StageCamera> = {
  eink: {x: 525, y: 500, w: 375, h: 555},
  rgb: {x: 500, y: 300, w: 420, h: 620},
  knob: {x: 422, y: 179, w: 280, h: 375},
  screen: {x: 571, y: 178, w: 280, h: 270},
  settings: {x: 571, y: 178, w: 380, h: 330},
  device: {x: 500, y: 400, w: 620, h: 765},
};

export type StageAnnotationSpec = {
  readonly text: string;
  readonly left: StagePoint;
  readonly right: StagePoint;
  readonly prefer: 'left' | 'right';
  readonly dy: -1 | 1;
  readonly diag: number;
  readonly run: number;
};

function annotation(
  anchor: StageAnchorName,
  text: string,
  prefer: 'left' | 'right',
  dy: -1 | 1,
  diag: number,
  run: number,
): StageAnnotationSpec {
  return {
    text,
    left: STAGE_ANCHORS[anchor].left,
    right: STAGE_ANCHORS[anchor].right,
    prefer,
    dy,
    diag,
    run,
  };
}

export const STAGE_ANNOTATIONS: Record<
  DynamicTab,
  readonly StageAnnotationSpec[]
> = {
  device: [
    annotation('focKnob', 'FOC KNOB', 'left', -1, 20, 34),
    annotation('oled', 'OLED', 'right', -1, 18, 10),
    annotation('buttons', 'BUTTONS', 'left', 1, 20, 34),
    annotation('swd', 'SWD', 'left', 1, 34, 14),
    annotation('indicator', 'INDICATOR', 'right', 1, 28, 72),
    annotation('eink', 'E-INK', 'right', 1, 24, 46),
  ],
  knob: [annotation('focKnob', 'FOC KNOB', 'left', -1, 26, 24)],
  screen: [annotation('oled', 'OLED', 'right', -1, 28, 36)],
  eink: [annotation('eink', 'E-INK', 'right', -1, 20, 26)],
  rgb: [
    annotation('focKnobRgb', 'FOC KNOB', 'left', 1, 18, 20),
    annotation('buttons', 'BUTTONS', 'left', 1, 20, 30),
    annotation('indicator', 'INDICATOR', 'right', 1, 16, 14),
  ],
  settings: [
    annotation('oled', 'OLED', 'right', -1, 32, 40),
    annotation('buttons', 'BUTTONS', 'right', 1, 24, 32),
    annotation('indicator', 'INDICATOR', 'right', -1, 36, 56),
  ],
};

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

function wrapAnnotationText(
  text: string,
  fontSize: number,
  maxWidth: number,
) {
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

export function buildAnnotations(
  specs: readonly StageAnnotationSpec[],
  camera: StageCamera,
  width: number,
  height: number,
): string {
  if (width <= 0 || height <= 0) return '';
  const zoom = computeZoom(camera, width, height);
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

export function buildOledContent(oled: OledModel): string {
  const screen = STAGE_ART.oledScreen;
  if (oled.page === 0) {
    const slotSize = screen.height / 4;
    const slotX = screen.x + (screen.width - slotSize) / 2;
    const centerX = screen.x + screen.width / 2;
    const iconSize = 26;
    const bg = '#14161a';
    const fg = '#eef3fb';
    return oled.slots
      .map((slot) => {
        const top = screen.y + slotSize * slot.index;
        const rect = slot.selected
          ? `<rect x="${slotX.toFixed(2)}" y="${top.toFixed(2)}" width="${slotSize.toFixed(2)}" height="${slotSize.toFixed(2)}" fill="${fg}"/>`
          : '';
        const baseline = top + slotSize / 2 + iconSize * 0.35;
        return `<g>${rect}<text x="${centerX}" y="${baseline.toFixed(2)}" text-anchor="middle" font-family="'HW75 Icons'" font-size="${iconSize}" fill="${slot.selected ? bg : fg}">${slot.icon}</text></g>`;
      })
      .join('');
  }
  if (oled.page === 1) {
    const heights = [26, 44, 70, 52, 34];
    const bottom = screen.y + screen.height - 25;
    const max = screen.height - 50;
    const barWidth = 4.6;
    const gap = 3.4;
    const centerX = screen.x + screen.width / 2;
    const railHalf = screen.width / 2 - 3;
    const startX =
      centerX -
      (heights.length * barWidth + (heights.length - 1) * gap) / 2;
    const bars = heights
      .map((height, index) => {
        const x = startX + index * (barWidth + gap);
        return `<rect x="${x.toFixed(2)}" y="${bottom - max}" width="${barWidth}" height="${max}" rx="1.4" fill="none" stroke="#515c70" stroke-width="1"/><rect x="${x.toFixed(2)}" y="${bottom - height}" width="${barWidth}" height="${height}" rx="1.4" fill="#eef3fb"/>`;
      })
      .join('');
    return `<g>${bars}<line x1="${centerX - railHalf}" y1="${bottom - 82}" x2="${centerX + railHalf}" y2="${bottom - 82}" stroke="#eef3fb" stroke-width="1" stroke-dasharray="3 2" opacity="0.7"/></g>`;
  }
  return `<g transform="translate(-6 -26)" fill="none" stroke="#eef3fb" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M 558 194 L 555 182 L 567 190 Z"/><path d="M 586 194 L 589 182 L 577 190 Z"/><circle cx="572" cy="210" r="20"/><circle cx="565" cy="206" r="2.2" fill="#eef3fb" stroke="none"/><circle cx="579" cy="206" r="2.2" fill="#eef3fb" stroke="none"/><path d="M 563 216 Q 572 224 581 216"/></g>`;
}

export function buildOledLayer(content: string): string {
  const screen = STAGE_ART.oledScreen;
  return `<g clip-path="url(#oled-screen-clip)"><rect x="${screen.x}" y="${screen.y}" width="${screen.width}" height="${screen.height}" fill="#14161a"/><g class="dynamic-oled-content">${content}</g></g>`;
}

export function buildEinkLayer(previewUrl: string): string {
  const screen = STAGE_ART.einkScreen;
  return `<g clip-path="url(#eink-screen-clip)"><rect x="${screen.x}" y="${screen.y}" width="${screen.width}" height="${screen.height}" fill="#ffffff"/><image href="${previewUrl}" x="${screen.x}" y="${screen.y}" width="${screen.width}" height="${screen.height}" preserveAspectRatio="none" style="image-rendering: pixelated"/></g>`;
}

export function buildGlowLayer(): string {
  const {housingClip, buttonLeds, glowRadius} = STAGE_ART;
  return `
  <defs>
    <clipPath id="dynamic-housing-clip">
      <rect x="${housingClip.x}" y="${housingClip.y}" width="${housingClip.width}" height="${housingClip.height}" rx="${housingClip.rx}" />
    </clipPath>
    <radialGradient id="dynamic-glow-grad">
      <stop offset="0%" class="dynamic-glow-stop-0" />
      <stop offset="45%" class="dynamic-glow-stop-1" />
      <stop offset="100%" class="dynamic-glow-stop-2" />
    </radialGradient>
  </defs>
  <g class="dynamic-glow-layer" clip-path="url(#dynamic-housing-clip)">
    <circle cx="${buttonLeds.left.x}" cy="${buttonLeds.left.y}" r="${glowRadius}" fill="url(#dynamic-glow-grad)" />
    <circle cx="${buttonLeds.right.x}" cy="${buttonLeds.right.y}" r="${glowRadius}" fill="url(#dynamic-glow-grad)" />
  </g>
`;
}

export function prepareModuleArt(raw: string): string {
  return raw
    .replace(/<\?xml[^>]*\?>\s*/, '')
    .replace(/<style>[\s\S]*?<\/style>\s*/, '')
    .trim();
}
