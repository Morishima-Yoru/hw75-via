import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import styled from 'styled-components';
import type {OledModel, RgbDiagramModel} from 'src/utils/dynamic-module-view';
import type {DynamicTab} from 'src/utils/dynamic-sections';
import {
  STAGE_ANNOTATIONS,
  STAGE_CAMERAS,
  buildAnnotations,
  buildCameraTransform,
  buildEinkLayer,
  buildGlowLayer,
  buildOledContent,
  buildOledLayer,
  prepareModuleArt,
} from 'src/utils/dynamic-stage';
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
        glowGroup.innerHTML = buildGlowLayer();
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
  const camera = STAGE_CAMERAS[effectiveSection];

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
    const target = buildCameraTransform(camera, size.w, size.h).transform;
    const previousSection = renderedCameraRef.current;
    const transition = `transform ${CAMERA_TRANSITION_MS}ms cubic-bezier(0.22, 0.82, 0.24, 1)`;
    const animateOnConnect =
      previousSection === null && connected && effectiveSection !== 'device';

    if (animateOnConnect) {
      const origin = STAGE_CAMERAS.device;
      module.style.transition = 'none';
      module.style.transform = buildCameraTransform(
        origin,
        size.w,
        size.h,
      ).transform;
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
      group.innerHTML = buildEinkLayer(previewUrl);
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
    const content = connected ? buildOledContent(oled) : oledMarkupRef.current;
    if (connected) oledMarkupRef.current = content;
    if (connected || !group.firstChild) {
      group.innerHTML = buildOledLayer(content);
    }
    group.style.opacity = connected ? '1' : '0';
  }, [connected, oled]);

  useLayoutEffect(() => {
    const group = annotationsRef.current;
    if (!group || !size.w || !size.h) return;
    const markup = buildAnnotations(
      STAGE_ANNOTATIONS[effectiveSection],
      camera,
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
