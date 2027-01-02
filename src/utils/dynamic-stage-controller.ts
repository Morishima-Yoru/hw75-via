import type {OledModel, RgbDiagramModel} from './dynamic-module-view';
import type {DynamicTab} from './dynamic-sections';
import {
  STAGE_ANNOTATIONS,
  STAGE_CAMERAS,
  buildAnnotations,
  buildCameraTransform,
  buildEinkLayer,
  buildOledContent,
  buildOledLayer,
} from './dynamic-stage';

export type StageView = {
  readonly connected: boolean;
  readonly section: DynamicTab;
  readonly oled: OledModel;
  readonly rgb: RgbDiagramModel;
  readonly previewUrl: string | undefined;
  readonly width: number;
  readonly height: number;
};

export type StageCameraFrame = {
  readonly transition: string;
  readonly transform: string;
};

export type StageAnnotationFrame = {
  readonly markup?: string;
  readonly transition: string;
  readonly opacity: number;
};

export type StageLayerFrame = {
  readonly markup?: string;
  readonly visible: boolean;
};

export type StageGlowFrame = {
  readonly opacity: string;
  readonly layerClass: string;
  readonly duration: string;
};

export type StageSurface = {
  showRoot(): void;
  setViewBox(width: number, height: number): void;
  setCamera(frame: StageCameraFrame): void;
  reflowCamera(): void;
  setAnnotations(frame: StageAnnotationFrame): void;
  reflowAnnotations(): void;
  setOled(frame: StageLayerFrame): void;
  setEink(frame: StageLayerFrame): void;
  setGlow(frame: StageGlowFrame): void;
};

export type StageScheduler = {
  setTimeout(callback: () => void, delayMs: number): number;
  clearTimeout(id: number): void;
  requestAnimationFrame(callback: () => void): number;
  cancelAnimationFrame(id: number): void;
};

export type StageController = {
  update(view: StageView): void;
  dispose(): void;
};

const CAMERA_TRANSITION_MS = 600;
const CAMERA_TRANSITION = `transform ${CAMERA_TRANSITION_MS}ms cubic-bezier(0.22, 0.82, 0.24, 1)`;
const ANNOTATION_FADE_OUT_MS = 160;
const ANNOTATION_FADE_IN_MS = 260;
const ANNOTATION_FADE_IN_DELAY_MS =
  CAMERA_TRANSITION_MS - ANNOTATION_FADE_IN_MS - 40;

const defaultScheduler: StageScheduler = {
  setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
  clearTimeout: (id) => window.clearTimeout(id),
  requestAnimationFrame: (callback) => window.requestAnimationFrame(callback),
  cancelAnimationFrame: (id) => window.cancelAnimationFrame(id),
};

type AppliedView = {
  readonly connected: boolean;
  readonly effectiveSection: DynamicTab;
  readonly width: number;
  readonly height: number;
  readonly oled: OledModel;
  readonly previewUrl: string | undefined;
  readonly glowOpacity: number;
  readonly glowClass: string;
  readonly glowDuration: string;
};

export function createStageController(
  surface: StageSurface,
  scheduler: StageScheduler = defaultScheduler,
): StageController {
  let previousCamera: DynamicTab | null = null;
  let previousAnnotations: DynamicTab | null = null;
  let annotationTimer: number | null = null;
  let annotationFrame: number | null = null;
  let applied: AppliedView | null = null;
  let oledMarkup = '';
  let oledRendered = false;

  function clearPending() {
    if (annotationTimer !== null) {
      scheduler.clearTimeout(annotationTimer);
      annotationTimer = null;
    }
    if (annotationFrame !== null) {
      scheduler.cancelAnimationFrame(annotationFrame);
      annotationFrame = null;
    }
  }

  function updateCamera(
    effectiveSection: DynamicTab,
    connected: boolean,
    width: number,
    height: number,
  ) {
    if (!width || !height) return;
    const target = buildCameraTransform(
      STAGE_CAMERAS[effectiveSection],
      width,
      height,
    ).transform;
    const previousSection = previousCamera;
    const animateOnConnect =
      previousSection === null && connected && effectiveSection !== 'device';
    if (animateOnConnect) {
      surface.setCamera({
        transition: 'none',
        transform: buildCameraTransform(
          STAGE_CAMERAS.device,
          width,
          height,
        ).transform,
      });
      surface.showRoot();
      surface.reflowCamera();
      surface.setCamera({transition: CAMERA_TRANSITION, transform: target});
    } else {
      const cameraChanged =
        previousSection !== null && previousSection !== effectiveSection;
      surface.setCamera({
        transition: cameraChanged ? CAMERA_TRANSITION : 'none',
        transform: target,
      });
      surface.showRoot();
    }
    previousCamera = effectiveSection;
  }

  function fadeInAnnotations(markup: string) {
    surface.setAnnotations({markup, transition: 'none', opacity: 0});
    surface.reflowAnnotations();
    annotationFrame = scheduler.requestAnimationFrame(() => {
      annotationFrame = null;
      surface.setAnnotations({
        transition: `opacity ${ANNOTATION_FADE_IN_MS}ms ease`,
        opacity: 1,
      });
    });
  }

  function updateAnnotations(
    effectiveSection: DynamicTab,
    width: number,
    height: number,
  ) {
    clearPending();
    if (!width || !height) return;
    const markup = buildAnnotations(
      STAGE_ANNOTATIONS[effectiveSection],
      STAGE_CAMERAS[effectiveSection],
      width,
      height,
    );
    const previousAnnotationSection = previousAnnotations;
    previousAnnotations = effectiveSection;
    if (previousAnnotationSection === null) {
      surface.setAnnotations({markup, transition: 'none', opacity: 1});
    } else if (previousAnnotationSection !== effectiveSection) {
      surface.setAnnotations({
        transition: `opacity ${ANNOTATION_FADE_OUT_MS}ms ease`,
        opacity: 0,
      });
      annotationTimer = scheduler.setTimeout(() => {
        annotationTimer = null;
        fadeInAnnotations(markup);
      }, ANNOTATION_FADE_IN_DELAY_MS);
    } else {
      surface.setAnnotations({markup, transition: 'none', opacity: 1});
    }
  }

  function updateGlow(rgb: RgbDiagramModel) {
    surface.setGlow({
      opacity: rgb.glowOpacity.toFixed(2),
      layerClass: `dynamic-glow-layer ${rgb.glowClass}`.trim(),
      duration: rgb.glowDuration,
    });
  }

  function updateEink(connected: boolean, previewUrl: string | undefined) {
    if (connected && previewUrl) {
      surface.setEink({markup: buildEinkLayer(previewUrl), visible: true});
    } else {
      surface.setEink({visible: false});
    }
  }

  function updateOled(connected: boolean, oled: OledModel) {
    const content = connected ? buildOledContent(oled) : oledMarkup;
    if (connected) oledMarkup = content;
    if (connected || !oledRendered) {
      surface.setOled({markup: buildOledLayer(content), visible: connected});
      oledRendered = true;
    } else {
      surface.setOled({visible: false});
    }
  }

  function update(view: StageView) {
    const {connected, width, height, oled, rgb, previewUrl} = view;
    const effectiveSection = connected ? view.section : 'device';
    const stageChanged =
      applied === null ||
      applied.effectiveSection !== effectiveSection ||
      applied.width !== width ||
      applied.height !== height;
    const cameraChanged =
      stageChanged || (applied !== null && applied.connected !== connected);
    const viewBoxChanged =
      applied === null ||
      applied.width !== width ||
      applied.height !== height;
    const glowChanged =
      applied === null ||
      applied.glowOpacity !== rgb.glowOpacity ||
      applied.glowClass !== rgb.glowClass ||
      applied.glowDuration !== rgb.glowDuration;
    const einkChanged =
      applied === null ||
      applied.connected !== connected ||
      applied.previewUrl !== previewUrl;
    const oledChanged =
      applied === null ||
      applied.connected !== connected ||
      applied.oled !== oled;

    if (glowChanged) updateGlow(rgb);
    if (viewBoxChanged && width && height) {
      surface.setViewBox(width, height);
    }
    if (cameraChanged) {
      updateCamera(effectiveSection, connected, width, height);
    }
    if (einkChanged) updateEink(connected, previewUrl);
    if (oledChanged) updateOled(connected, oled);
    if (stageChanged) {
      updateAnnotations(effectiveSection, width, height);
    }

    applied = {
      connected,
      effectiveSection,
      width,
      height,
      oled,
      previewUrl,
      glowOpacity: rgb.glowOpacity,
      glowClass: rgb.glowClass,
      glowDuration: rgb.glowDuration,
    };
  }

  return {
    update,
    dispose() {
      clearPending();
    },
  };
}
