import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import styled from 'styled-components';
import type {OledModel, RgbDiagramModel} from 'src/utils/dynamic-module-view';
import type {DynamicTab} from 'src/utils/dynamic-sections';
import {buildGlowLayer, prepareModuleArt} from 'src/utils/dynamic-stage';
import {
  createStageController,
  type StageController,
  type StageSurface,
} from 'src/utils/dynamic-stage-controller';
import moduleArt from './hw75-dynamic-module.svg?raw';

const BASE_SVG = prepareModuleArt(moduleArt);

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

type Props = {
  connected: boolean;
  section: DynamicTab;
  oled: OledModel;
  rgb: RgbDiagramModel;
  previewUrl: string | undefined;
};

type SurfaceElements = {
  readonly root: HTMLDivElement;
  readonly module: SVGGElement | null;
  readonly annotations: SVGGElement | null;
  readonly live: SVGGElement | null;
  readonly glow: SVGGElement | null;
};

function liveGroup(live: SVGGElement, id: string) {
  let group = live.querySelector<SVGGElement>(`#${id}`);
  if (!group) {
    group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    group.setAttribute('id', id);
    live.appendChild(group);
  }
  return group;
}

function createDomSurface({
  root,
  module,
  annotations,
  live,
  glow,
}: SurfaceElements): StageSurface {
  return {
    showRoot() {
      root.style.visibility = 'visible';
    },
    setViewBox(width, height) {
      root
        .querySelector('svg')
        ?.setAttribute('viewBox', `0 0 ${width} ${height}`);
    },
    setCamera({transition, transform}) {
      if (!module) return;
      module.style.transition = transition;
      module.style.transform = transform;
    },
    reflowCamera() {
      if (!module) return;
      void module.getBoundingClientRect();
    },
    setAnnotations({markup, transition, opacity}) {
      if (!annotations) return;
      if (markup !== undefined) annotations.innerHTML = markup;
      annotations.style.transition = transition;
      annotations.style.opacity = String(opacity);
    },
    reflowAnnotations() {
      if (!annotations) return;
      void annotations.getBoundingClientRect();
    },
    setOled({markup, visible}) {
      if (!live) return;
      const group = liveGroup(live, 'dynamic-oled-live');
      if (markup !== undefined) group.innerHTML = markup;
      group.style.opacity = visible ? '1' : '0';
    },
    setEink({markup, visible}) {
      if (!live) return;
      const group = liveGroup(live, 'dynamic-eink-live');
      if (markup !== undefined) group.innerHTML = markup;
      group.style.opacity = visible ? '1' : '0';
    },
    setGlow({opacity, layerClass, duration}) {
      if (!glow) return;
      glow.style.opacity = opacity;
      const layer = glow.querySelector(
        '.dynamic-glow-layer',
      ) as SVGElement | null;
      if (layer) {
        layer.setAttribute('class', layerClass);
        layer.style.animationDuration = duration;
      }
    },
  };
}

export function DynamicModuleDiagram({
  connected,
  section,
  oled,
  rgb,
  previewUrl,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<StageController | null>(null);
  const [size, setSize] = useState({w: 0, h: 0});

  useLayoutEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    root.innerHTML = BASE_SVG;
    const svg = root.querySelector('svg');
    const module = root.querySelector('#module') as SVGGElement | null;
    const annotations = root.querySelector('#annotations');
    let live: SVGGElement | null = null;
    let annotationsGroup: SVGGElement | null = null;
    let glowGroup: SVGGElement | null = null;

    if (svg && module && annotations) {
      svg.setAttribute('preserveAspectRatio', 'none');
      live = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      live.setAttribute('id', 'dynamic-live');
      module.insertBefore(live, annotations);

      annotationsGroup = document.createElementNS(
        'http://www.w3.org/2000/svg',
        'g',
      );
      annotationsGroup.setAttribute('id', 'dynamic-annotations');
      svg.appendChild(annotationsGroup);

      const armor = root.querySelector('#button-armor');
      const indicatorGroup = root.querySelector('#indicator');
      if (armor && indicatorGroup) {
        glowGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        glowGroup.setAttribute('id', 'dynamic-glow');
        glowGroup.style.opacity = '0';
        glowGroup.innerHTML = buildGlowLayer();
        armor.after(glowGroup);
      }
    }

    const controller = createStageController(
      createDomSurface({
        root,
        module,
        annotations: annotationsGroup,
        live,
        glow: glowGroup,
      }),
    );
    controllerRef.current = controller;
    return () => {
      controller.dispose();
      controllerRef.current = null;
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

  useLayoutEffect(() => {
    controllerRef.current?.update({
      connected,
      section,
      oled,
      rgb,
      previewUrl,
      width: size.w,
      height: size.h,
    });
  }, [connected, section, oled, rgb, previewUrl, size.w, size.h]);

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
