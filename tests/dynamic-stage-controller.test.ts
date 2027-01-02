import {expect, test} from 'bun:test';
import type {OledModel, RgbDiagramModel} from '../src/utils/dynamic-module-view';
import type {DynamicTab} from '../src/utils/dynamic-sections';
import {
  STAGE_ANNOTATIONS,
  STAGE_CAMERAS,
  buildAnnotations,
  buildEinkLayer,
  buildOledContent,
  buildOledLayer,
} from '../src/utils/dynamic-stage';
import {
  createStageController,
  type StageScheduler,
  type StageSurface,
  type StageView,
} from '../src/utils/dynamic-stage-controller';

type SurfaceCall =
  | {readonly op: 'showRoot'}
  | {readonly op: 'setViewBox'; readonly width: number; readonly height: number}
  | {
      readonly op: 'setCamera';
      readonly transition: string;
      readonly transform: string;
    }
  | {readonly op: 'reflowCamera'}
  | {
      readonly op: 'setAnnotations';
      readonly markup?: string;
      readonly transition: string;
      readonly opacity: number;
    }
  | {readonly op: 'reflowAnnotations'}
  | {readonly op: 'setOled'; readonly markup?: string; readonly visible: boolean}
  | {readonly op: 'setEink'; readonly markup?: string; readonly visible: boolean}
  | {
      readonly op: 'setGlow';
      readonly opacity: string;
      readonly layerClass: string;
      readonly duration: string;
    };

function createFakeSurface() {
  const calls: SurfaceCall[] = [];
  const surface: StageSurface = {
    showRoot: () => {
      calls.push({op: 'showRoot'});
    },
    setViewBox: (width, height) => {
      calls.push({op: 'setViewBox', width, height});
    },
    setCamera: ({transition, transform}) => {
      calls.push({op: 'setCamera', transition, transform});
    },
    reflowCamera: () => {
      calls.push({op: 'reflowCamera'});
    },
    setAnnotations: (frame) => {
      calls.push({op: 'setAnnotations', ...frame});
    },
    reflowAnnotations: () => {
      calls.push({op: 'reflowAnnotations'});
    },
    setOled: (frame) => {
      calls.push({op: 'setOled', ...frame});
    },
    setEink: (frame) => {
      calls.push({op: 'setEink', ...frame});
    },
    setGlow: (frame) => {
      calls.push({op: 'setGlow', ...frame});
    },
  };
  return {surface, calls};
}

function createFakeScheduler() {
  let nextId = 1;
  const timeouts = new Map<number, () => void>();
  const frames = new Map<number, () => void>();
  const timeoutDelays: number[] = [];
  const cancelledTimeouts: number[] = [];
  const cancelledFrames: number[] = [];
  const scheduler: StageScheduler = {
    setTimeout: (callback, delayMs) => {
      const id = nextId++;
      timeouts.set(id, callback);
      timeoutDelays.push(delayMs);
      return id;
    },
    clearTimeout: (id) => {
      cancelledTimeouts.push(id);
      timeouts.delete(id);
    },
    requestAnimationFrame: (callback) => {
      const id = nextId++;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id) => {
      cancelledFrames.push(id);
      frames.delete(id);
    },
  };
  const flushTimeouts = () => {
    const entries = [...timeouts.entries()];
    timeouts.clear();
    for (const [, callback] of entries) callback();
  };
  const flushFrames = () => {
    const entries = [...frames.entries()];
    frames.clear();
    for (const [, callback] of entries) callback();
  };
  return {
    scheduler,
    timeoutDelays,
    cancelledTimeouts,
    cancelledFrames,
    pendingTimeouts: () => timeouts.size,
    pendingFrames: () => frames.size,
    flushTimeouts,
    flushFrames,
  };
}

const RGB: RgbDiagramModel = {
  underglowOn: false,
  underglowColor: '#000000',
  glowOpacity: 0.75,
  glowClass: 'dynamic-glow-breathe',
  glowDuration: '4s',
  indicatorOn: false,
  indicatorFill: '#111111',
  buttonFill: '#222222',
};

const OLED: OledModel = {
  page: 0,
  slots: [{index: 0, layerId: 1, icon: 'A', selected: true}],
};

function view(overrides: Partial<StageView> = {}): StageView {
  return {
    connected: false,
    section: 'device',
    oled: OLED,
    rgb: RGB,
    previewUrl: undefined,
    width: 600,
    height: 800,
    ...overrides,
  };
}

const CAMERA_TRANSITION =
  'transform 600ms cubic-bezier(0.22, 0.82, 0.24, 1)';

const TRANSFORM_600x800 = {
  eink: 'translate(-456.76px, -320.72px) scale(1.4414)',
  rgb: 'translate(-345.16px, 12.90px) scale(1.2903)',
  knob: 'translate(-600.27px, 18.13px) scale(2.1333)',
  screen: 'translate(-923.57px, 18.57px) scale(2.1429)',
  settings: 'translate(-601.58px, 118.95px) scale(1.5789)',
  device: 'translate(-183.87px, 12.90px) scale(0.9677)',
} as const satisfies Record<DynamicTab, string>;

const TRANSFORM_800x600 = {
  eink: 'translate(-167.57px, -240.54px) scale(1.0811)',
  rgb: 'translate(-83.87px, 9.68px) scale(0.9677)',
  knob: 'translate(-275.20px, 13.60px) scale(1.6000)',
  screen: 'translate(-868.89px, -95.56px) scale(2.2222)',
  settings: 'translate(-638.18px, -23.64px) scale(1.8182)',
  device: 'translate(7.84px, -13.73px) scale(0.7843)',
} as const satisfies Record<DynamicTab, string>;

const CAMERA_OPS = new Set<SurfaceCall['op']>([
  'showRoot',
  'setViewBox',
  'setCamera',
  'reflowCamera',
  'setAnnotations',
  'reflowAnnotations',
]);

function cameraCalls(calls: SurfaceCall[]) {
  return calls.filter(
    (call) =>
      call.op === 'setCamera' ||
      call.op === 'showRoot' ||
      call.op === 'reflowCamera',
  );
}

function stageCalls(calls: SurfaceCall[]) {
  return calls.filter((call) => CAMERA_OPS.has(call.op));
}

function annotationCalls(calls: SurfaceCall[]) {
  return calls.filter(
    (call) => call.op === 'setAnnotations' || call.op === 'reflowAnnotations',
  );
}

function oledCalls(calls: SurfaceCall[]) {
  return calls.filter((call) => call.op === 'setOled');
}

function einkCalls(calls: SurfaceCall[]) {
  return calls.filter((call) => call.op === 'setEink');
}

function glowCalls(calls: SurfaceCall[]) {
  return calls.filter((call) => call.op === 'setGlow');
}

test('initial mount positions the camera before showing the root', () => {
  const {surface, calls} = createFakeSurface();
  const {scheduler} = createFakeScheduler();
  const controller = createStageController(surface, scheduler);

  controller.update(view({connected: false, section: 'knob'}));

  expect(cameraCalls(calls)).toEqual([
    {op: 'setCamera', transition: 'none', transform: TRANSFORM_600x800.device},
    {op: 'showRoot'},
  ]);
  expect(annotationCalls(calls)).toEqual([
    {
      op: 'setAnnotations',
      markup: buildAnnotations(
        STAGE_ANNOTATIONS.device,
        STAGE_CAMERAS.device,
        600,
        800,
      ),
      transition: 'none',
      opacity: 1,
    },
  ]);
});

test('connect animation sets device origin, shows the root, reflows, then animates to target', () => {
  const {surface, calls} = createFakeSurface();
  const {scheduler} = createFakeScheduler();
  const controller = createStageController(surface, scheduler);

  controller.update(view({connected: true, section: 'knob'}));

  expect(cameraCalls(calls)).toEqual([
    {op: 'setCamera', transition: 'none', transform: TRANSFORM_600x800.device},
    {op: 'showRoot'},
    {op: 'reflowCamera'},
    {
      op: 'setCamera',
      transition: CAMERA_TRANSITION,
      transform: TRANSFORM_600x800.knob,
    },
  ]);
  expect(annotationCalls(calls)).toEqual([
    {
      op: 'setAnnotations',
      markup: buildAnnotations(
        STAGE_ANNOTATIONS.knob,
        STAGE_CAMERAS.knob,
        600,
        800,
      ),
      transition: 'none',
      opacity: 1,
    },
  ]);
});

test('section changes animate the camera while resizes snap without transition', () => {
  const {surface, calls} = createFakeSurface();
  const {scheduler} = createFakeScheduler();
  const controller = createStageController(surface, scheduler);
  controller.update(view({connected: true, section: 'knob'}));
  calls.length = 0;

  controller.update(view({connected: true, section: 'screen'}));

  expect(cameraCalls(calls)).toEqual([
    {
      op: 'setCamera',
      transition: CAMERA_TRANSITION,
      transform: TRANSFORM_600x800.screen,
    },
    {op: 'showRoot'},
  ]);

  calls.length = 0;
  controller.update(
    view({connected: true, section: 'screen', width: 800, height: 600}),
  );

  expect(cameraCalls(calls)).toEqual([
    {op: 'setCamera', transition: 'none', transform: TRANSFORM_800x600.screen},
    {op: 'showRoot'},
  ]);
});

test('same-section camera updates use no transition and leave annotations alone', () => {
  const {surface, calls} = createFakeSurface();
  const {scheduler} = createFakeScheduler();
  const controller = createStageController(surface, scheduler);
  controller.update(view({connected: false, section: 'device'}));
  calls.length = 0;

  controller.update(view({connected: true, section: 'device'}));

  expect(cameraCalls(calls)).toEqual([
    {op: 'setCamera', transition: 'none', transform: TRANSFORM_600x800.device},
    {op: 'showRoot'},
  ]);
  expect(annotationCalls(calls)).toEqual([]);
});

test('view box tracks measured size changes and skips zero sizes', () => {
  const {surface, calls} = createFakeSurface();
  const fake = createFakeScheduler();
  const controller = createStageController(surface, fake.scheduler);
  const viewBoxCalls = () =>
    calls.filter((call) => call.op === 'setViewBox');

  controller.update(
    view({connected: true, section: 'knob', width: 0, height: 0}),
  );
  expect(viewBoxCalls()).toEqual([]);

  controller.update(view({connected: true, section: 'knob'}));
  expect(viewBoxCalls()).toEqual([
    {op: 'setViewBox', width: 600, height: 800},
  ]);

  calls.length = 0;
  controller.update(view({connected: true, section: 'knob', oled: {page: 1}}));
  expect(viewBoxCalls()).toEqual([]);

  controller.update(
    view({connected: true, section: 'knob', width: 800, height: 600}),
  );
  expect(viewBoxCalls()).toEqual([
    {op: 'setViewBox', width: 800, height: 600},
  ]);
});

test('section change fades annotations out, waits 300ms, then fades in after a frame', () => {
  const {surface, calls} = createFakeSurface();
  const fake = createFakeScheduler();
  const controller = createStageController(surface, fake.scheduler);
  controller.update(view({connected: true, section: 'knob'}));
  calls.length = 0;

  controller.update(view({connected: true, section: 'screen'}));

  expect(annotationCalls(calls)).toEqual([
    {op: 'setAnnotations', transition: 'opacity 160ms ease', opacity: 0},
  ]);
  expect(fake.timeoutDelays).toEqual([300]);
  expect(fake.pendingTimeouts()).toBe(1);
  expect(fake.pendingFrames()).toBe(0);

  fake.flushTimeouts();

  expect(annotationCalls(calls)).toEqual([
    {op: 'setAnnotations', transition: 'opacity 160ms ease', opacity: 0},
    {
      op: 'setAnnotations',
      markup: buildAnnotations(
        STAGE_ANNOTATIONS.screen,
        STAGE_CAMERAS.screen,
        600,
        800,
      ),
      transition: 'none',
      opacity: 0,
    },
    {op: 'reflowAnnotations'},
  ]);
  expect(fake.pendingTimeouts()).toBe(0);
  expect(fake.pendingFrames()).toBe(1);

  fake.flushFrames();

  expect(annotationCalls(calls)).toEqual([
    {op: 'setAnnotations', transition: 'opacity 160ms ease', opacity: 0},
    {
      op: 'setAnnotations',
      markup: buildAnnotations(
        STAGE_ANNOTATIONS.screen,
        STAGE_CAMERAS.screen,
        600,
        800,
      ),
      transition: 'none',
      opacity: 0,
    },
    {op: 'reflowAnnotations'},
    {op: 'setAnnotations', transition: 'opacity 260ms ease', opacity: 1},
  ]);
});

test('same-section annotation updates replace markup immediately', () => {
  const {surface, calls} = createFakeSurface();
  const fake = createFakeScheduler();
  const controller = createStageController(surface, fake.scheduler);
  controller.update(view({connected: true, section: 'knob'}));
  calls.length = 0;

  controller.update(
    view({connected: true, section: 'knob', width: 800, height: 600}),
  );

  expect(annotationCalls(calls)).toEqual([
    {
      op: 'setAnnotations',
      markup: buildAnnotations(
        STAGE_ANNOTATIONS.knob,
        STAGE_CAMERAS.knob,
        800,
        600,
      ),
      transition: 'none',
      opacity: 1,
    },
  ]);
  expect(fake.pendingTimeouts()).toBe(0);
  expect(fake.pendingFrames()).toBe(0);
});

test('re-rendering cancels pending annotation timeout and fade-in frame', () => {
  const {surface, calls} = createFakeSurface();
  const fake = createFakeScheduler();
  const controller = createStageController(surface, fake.scheduler);
  controller.update(view({connected: true, section: 'knob'}));
  calls.length = 0;

  controller.update(view({connected: true, section: 'screen'}));
  expect(fake.pendingTimeouts()).toBe(1);

  controller.update(view({connected: true, section: 'eink'}));
  expect(fake.cancelledTimeouts).toHaveLength(1);
  expect(fake.pendingTimeouts()).toBe(1);
  calls.length = 0;

  fake.flushTimeouts();

  expect(annotationCalls(calls)).toEqual([
    {
      op: 'setAnnotations',
      markup: buildAnnotations(
        STAGE_ANNOTATIONS.eink,
        STAGE_CAMERAS.eink,
        600,
        800,
      ),
      transition: 'none',
      opacity: 0,
    },
    {op: 'reflowAnnotations'},
  ]);
  expect(fake.pendingFrames()).toBe(1);
  calls.length = 0;

  controller.update(
    view({connected: true, section: 'eink', width: 800, height: 600}),
  );
  expect(fake.cancelledFrames).toHaveLength(1);
  expect(fake.pendingFrames()).toBe(0);
  expect(annotationCalls(calls)).toEqual([
    {
      op: 'setAnnotations',
      markup: buildAnnotations(
        STAGE_ANNOTATIONS.eink,
        STAGE_CAMERAS.eink,
        800,
        600,
      ),
      transition: 'none',
      opacity: 1,
    },
  ]);
  calls.length = 0;
  fake.flushFrames();
  expect(annotationCalls(calls)).toEqual([]);
});

test('dispose cancels pending annotation timeout and fade-in frame', () => {
  const timeoutRun = createFakeSurface();
  const timeoutScheduler = createFakeScheduler();
  const timeoutController = createStageController(
    timeoutRun.surface,
    timeoutScheduler.scheduler,
  );
  timeoutController.update(view({connected: true, section: 'knob'}));
  timeoutController.update(view({connected: true, section: 'screen'}));
  timeoutRun.calls.length = 0;

  timeoutController.dispose();

  expect(timeoutScheduler.cancelledTimeouts).toHaveLength(1);
  expect(timeoutScheduler.pendingTimeouts()).toBe(0);
  timeoutScheduler.flushTimeouts();
  expect(annotationCalls(timeoutRun.calls)).toEqual([]);

  const frameRun = createFakeSurface();
  const frameScheduler = createFakeScheduler();
  const frameController = createStageController(
    frameRun.surface,
    frameScheduler.scheduler,
  );
  frameController.update(view({connected: true, section: 'knob'}));
  frameController.update(view({connected: true, section: 'screen'}));
  frameScheduler.flushTimeouts();
  frameRun.calls.length = 0;

  frameController.dispose();

  expect(frameScheduler.cancelledFrames).toHaveLength(1);
  expect(frameScheduler.pendingFrames()).toBe(0);
  frameScheduler.flushFrames();
  expect(annotationCalls(frameRun.calls)).toEqual([]);
});

test('OLED renders the connected layer and preserves retained markup on disconnect', () => {
  const {surface, calls} = createFakeSurface();
  const fake = createFakeScheduler();
  const controller = createStageController(surface, fake.scheduler);
  controller.update(view({connected: false}));
  calls.length = 0;

  controller.update(view({connected: true}));

  expect(oledCalls(calls)).toEqual([
    {
      op: 'setOled',
      markup: buildOledLayer(buildOledContent(OLED)),
      visible: true,
    },
  ]);

  calls.length = 0;
  controller.update(view({connected: false}));

  expect(oledCalls(calls)).toEqual([{op: 'setOled', visible: false}]);

  calls.length = 0;
  controller.update(view({connected: false, oled: {page: 2}}));

  expect(oledCalls(calls)).toEqual([{op: 'setOled', visible: false}]);
});

test('OLED initial disconnected render writes the empty layer once', () => {
  const {surface, calls} = createFakeSurface();
  const fake = createFakeScheduler();
  const controller = createStageController(surface, fake.scheduler);

  controller.update(view({connected: false}));

  expect(oledCalls(calls)).toEqual([
    {op: 'setOled', markup: buildOledLayer(''), visible: false},
  ]);

  calls.length = 0;
  controller.update(view({connected: false, rgb: {...RGB, glowOpacity: 0.5}}));

  expect(oledCalls(calls)).toEqual([]);

  controller.update(view({connected: false, oled: {page: 1}}));

  expect(oledCalls(calls)).toEqual([{op: 'setOled', visible: false}]);
});

test('E-Ink renders only when connected with a preview URL', () => {
  const {surface, calls} = createFakeSurface();
  const fake = createFakeScheduler();
  const controller = createStageController(surface, fake.scheduler);

  controller.update(view({connected: true, previewUrl: undefined}));
  expect(einkCalls(calls)).toEqual([{op: 'setEink', visible: false}]);

  calls.length = 0;
  controller.update(view({connected: true, previewUrl: 'blob:frame-1'}));
  expect(einkCalls(calls)).toEqual([
    {op: 'setEink', markup: buildEinkLayer('blob:frame-1'), visible: true},
  ]);

  calls.length = 0;
  controller.update(view({connected: true, previewUrl: 'blob:frame-2'}));
  expect(einkCalls(calls)).toEqual([
    {op: 'setEink', markup: buildEinkLayer('blob:frame-2'), visible: true},
  ]);

  calls.length = 0;
  controller.update(view({connected: false, previewUrl: 'blob:frame-2'}));
  expect(einkCalls(calls)).toEqual([{op: 'setEink', visible: false}]);

  calls.length = 0;
  controller.update(view({connected: true, previewUrl: undefined}));
  expect(einkCalls(calls)).toEqual([{op: 'setEink', visible: false}]);
});

test('glow updates opacity, layer class and animation duration', () => {
  const {surface, calls} = createFakeSurface();
  const fake = createFakeScheduler();
  const controller = createStageController(surface, fake.scheduler);

  controller.update(view({connected: true, rgb: RGB}));
  expect(glowCalls(calls)).toEqual([
    {
      op: 'setGlow',
      opacity: '0.75',
      layerClass: 'dynamic-glow-layer dynamic-glow-breathe',
      duration: '4s',
    },
  ]);

  calls.length = 0;
  const dimmed = {...RGB, glowOpacity: 0.4, glowClass: '', glowDuration: '1.5s'};
  controller.update(view({connected: true, rgb: dimmed}));
  expect(glowCalls(calls)).toEqual([
    {
      op: 'setGlow',
      opacity: '0.40',
      layerClass: 'dynamic-glow-layer',
      duration: '1.5s',
    },
  ]);

  calls.length = 0;
  controller.update(
    view({
      connected: true,
      rgb: {...dimmed, underglowColor: '#123456', indicatorFill: '#abcdef'},
    }),
  );
  expect(glowCalls(calls)).toEqual([]);
});

test('OLED, E-Ink and glow updates do not re-run camera or annotation policy', () => {
  const {surface, calls} = createFakeSurface();
  const fake = createFakeScheduler();
  const controller = createStageController(surface, fake.scheduler);
  controller.update(view({connected: true, section: 'knob'}));
  calls.length = 0;

  const oled: OledModel = {page: 2};
  const rgb = {
    ...RGB,
    glowOpacity: 0.25,
    glowClass: 'dynamic-glow-swirl',
    glowDuration: '2s',
  };
  controller.update(
    view({
      connected: true,
      section: 'knob',
      oled,
      rgb,
      previewUrl: 'blob:eink',
    }),
  );

  expect(cameraCalls(calls)).toEqual([]);
  expect(annotationCalls(calls)).toEqual([]);
  expect(calls).toEqual([
    {
      op: 'setGlow',
      opacity: '0.25',
      layerClass: 'dynamic-glow-layer dynamic-glow-swirl',
      duration: '2s',
    },
    {op: 'setEink', markup: buildEinkLayer('blob:eink'), visible: true},
    {
      op: 'setOled',
      markup: buildOledLayer(buildOledContent(oled)),
      visible: true,
    },
  ]);
});

test('section prop changes while disconnected leave camera and annotations untouched', () => {
  const {surface, calls} = createFakeSurface();
  const fake = createFakeScheduler();
  const controller = createStageController(surface, fake.scheduler);
  controller.update(view({connected: false, section: 'device'}));
  calls.length = 0;

  controller.update(view({connected: false, section: 'rgb'}));

  expect(cameraCalls(calls)).toEqual([]);
  expect(annotationCalls(calls)).toEqual([]);
});

test('zero size skips camera and annotations without advancing previous section state', () => {
  const {surface, calls} = createFakeSurface();
  const {scheduler} = createFakeScheduler();
  const controller = createStageController(surface, scheduler);

  controller.update(
    view({connected: true, section: 'knob', width: 0, height: 0}),
  );
  expect(stageCalls(calls)).toEqual([]);
  calls.length = 0;

  controller.update(view({connected: true, section: 'screen'}));

  expect(cameraCalls(calls)).toEqual([
    {op: 'setCamera', transition: 'none', transform: TRANSFORM_600x800.device},
    {op: 'showRoot'},
    {op: 'reflowCamera'},
    {
      op: 'setCamera',
      transition: CAMERA_TRANSITION,
      transform: TRANSFORM_600x800.screen,
    },
  ]);
  expect(annotationCalls(calls)).toEqual([
    {
      op: 'setAnnotations',
      markup: buildAnnotations(
        STAGE_ANNOTATIONS.screen,
        STAGE_CAMERAS.screen,
        600,
        800,
      ),
      transition: 'none',
      opacity: 1,
    },
  ]);
});
