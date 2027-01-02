import {expect, test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {
  STAGE_ANCHORS,
  STAGE_ANNOTATIONS,
  STAGE_ART,
  STAGE_CAMERAS,
  buildAnnotations,
  buildCameraTransform,
  buildEinkLayer,
  buildGlowLayer,
  buildOledContent,
  buildOledLayer,
  computeZoom,
  prepareModuleArt,
  type StageAnnotationSpec,
} from '../src/utils/dynamic-stage';

test('computeZoom scales to cover the camera and clamps its range', () => {
  const camera = {x: 0, y: 0, w: 400, h: 200};
  expect(computeZoom(camera, 800, 400)).toBe(2);
  expect(computeZoom(camera, 800, 300)).toBe(1.5);
  expect(computeZoom({x: 0, y: 0, w: 1, h: 1}, 100, 100)).toBe(6);
  expect(computeZoom({x: 0, y: 0, w: 1000, h: 1000}, 10, 20)).toBe(0.15);
});

test('computeZoom falls back to unit zoom for empty sizes', () => {
  const camera = {x: 0, y: 0, w: 400, h: 200};
  expect(computeZoom(camera, 0, 400)).toBe(1);
  expect(computeZoom(camera, 400, 0)).toBe(1);
  expect(computeZoom(camera, -10, 400)).toBe(1);
  expect(computeZoom(camera, 400, -10)).toBe(1);
});

test('buildCameraTransform centers the camera and formats its transform', () => {
  const camera = {x: 500, y: 300, w: 420, h: 620};
  const exact = buildCameraTransform(camera, 840, 620);
  expect(exact.zoom).toBe(1);
  expect(exact.x).toBe(-80);
  expect(exact.y).toBe(10);
  expect(exact.transform).toBe(
    'translate(-80.00px, 10.00px) scale(1.0000)',
  );

  const fractional = buildCameraTransform(
    {x: 10, y: 20, w: 300, h: 300},
    100,
    100,
  );
  expect(fractional.zoom).toBeCloseTo(1 / 3);
  expect(fractional.x).toBeCloseTo(46.6667, 3);
  expect(fractional.y).toBeCloseTo(43.3333, 3);
  expect(fractional.transform).toBe(
    'translate(46.67px, 43.33px) scale(0.3333)',
  );
});

test('buildCameraTransform keeps unit zoom when size is empty', () => {
  const camera = {x: 10, y: 20, w: 100, h: 100};
  expect(buildCameraTransform(camera, 0, 0).transform).toBe(
    'translate(-10.00px, -20.00px) scale(1.0000)',
  );
  expect(buildCameraTransform(camera, -4, 80).transform).toBe(
    'translate(-12.00px, 20.00px) scale(1.0000)',
  );
});

const TABS = ['eink', 'rgb', 'knob', 'screen', 'settings', 'device'] as const;

test('every DynamicTab has a camera and annotation spec', () => {
  expect(Object.keys(STAGE_CAMERAS).sort()).toEqual([...TABS].sort());
  expect(Object.keys(STAGE_ANNOTATIONS).sort()).toEqual([...TABS].sort());
  expect(STAGE_CAMERAS).toEqual({
    eink: {x: 525, y: 500, w: 375, h: 555},
    rgb: {x: 500, y: 300, w: 420, h: 620},
    knob: {x: 422, y: 179, w: 280, h: 375},
    screen: {x: 571, y: 178, w: 280, h: 270},
    settings: {x: 571, y: 178, w: 380, h: 330},
    device: {x: 500, y: 400, w: 620, h: 765},
  });
  const anchors = Object.values(STAGE_ANCHORS);
  for (const tab of TABS) {
    const camera = STAGE_CAMERAS[tab];
    expect(camera.w).toBeGreaterThan(0);
    expect(camera.h).toBeGreaterThan(0);
    const annotations = STAGE_ANNOTATIONS[tab];
    expect(annotations.length).toBeGreaterThan(0);
    for (const spec of annotations) {
      expect(spec.text.length).toBeGreaterThan(0);
      expect(spec.diag).toBeGreaterThan(0);
      expect(spec.run).toBeGreaterThan(0);
      expect(
        anchors.some(
          (edge) => edge.left === spec.left && edge.right === spec.right,
        ),
      ).toBe(true);
    }
  }
  expect(STAGE_ANNOTATIONS.device.map((spec) => spec.text)).toEqual([
    'FOC KNOB',
    'OLED',
    'BUTTONS',
    'SWD',
    'INDICATOR',
    'E-INK',
  ]);
  expect(STAGE_ANNOTATIONS.knob.map((spec) => spec.text)).toEqual(['FOC KNOB']);
  expect(STAGE_ANNOTATIONS.screen.map((spec) => spec.text)).toEqual(['OLED']);
  expect(STAGE_ANNOTATIONS.eink.map((spec) => spec.text)).toEqual(['E-INK']);
  expect(STAGE_ANNOTATIONS.rgb.map((spec) => spec.text)).toEqual([
    'FOC KNOB',
    'BUTTONS',
    'INDICATOR',
  ]);
  expect(STAGE_ANNOTATIONS.settings.map((spec) => spec.text)).toEqual([
    'OLED',
    'BUTTONS',
    'INDICATOR',
  ]);
});

function fittedCamera(width: number, height: number) {
  return {x: width / 2, y: height / 2, w: width, h: height};
}

function annotationSpec(
  overrides: Partial<StageAnnotationSpec> = {},
): StageAnnotationSpec {
  return {
    text: 'TEST',
    left: [100, 100],
    right: [200, 100],
    prefer: 'left',
    dy: -1,
    diag: 10,
    run: 20,
    ...overrides,
  };
}

test('annotations keep the preferred side when it fits', () => {
  const markup = buildAnnotations(
    [annotationSpec({left: [300, 150], right: [400, 150]})],
    fittedCamera(500, 300),
    500,
    300,
  );
  expect(markup).toBe(
    '<polyline class="dynamic-ann-line" points="300.00,150.00 287.00,137.00 261.00,137.00" />' +
      '<circle class="dynamic-ann-dot" cx="300.00" cy="150.00" r="4.16" />' +
      '<text class="dynamic-ann-text" font-size="13.00" text-anchor="end">' +
      '<tspan x="254.50" y="141.55">TEST</tspan></text>',
  );
});

test('annotations flip side when the preferred side does not fit', () => {
  const markup = buildAnnotations(
    [
      annotationSpec({
        left: [20, 100],
        right: [120, 100],
      }),
    ],
    fittedCamera(200, 200),
    200,
    200,
  );
  expect(markup).toBe(
    '<polyline class="dynamic-ann-line" points="120.00,100.00 133.00,87.00 159.00,87.00" />' +
      '<circle class="dynamic-ann-dot" cx="120.00" cy="100.00" r="4.16" />' +
      '<text class="dynamic-ann-text" font-size="13.00" text-anchor="start">' +
      '<tspan x="165.50" y="91.55">TEST</tspan></text>',
  );
});

test('annotations shrink the font when neither side fits at full size', () => {
  const markup = buildAnnotations(
    [
      annotationSpec({
        text: 'ABCDEFGHIJ',
        left: [80, 100],
        right: [80, 100],
      }),
    ],
    fittedCamera(160, 200),
    160,
    200,
  );
  expect(markup).toContain('font-size="12.00"');
  expect(markup).toContain('text-anchor="end"');
  expect(markup).toContain('>ABCDEFGHIJ</tspan>');
});

test('annotations keep shrinking to the minimum font size', () => {
  const markup = buildAnnotations(
    [
      annotationSpec({
        text: 'ABCDEFGHIJ',
        left: [50, 100],
        right: [50, 100],
      }),
    ],
    fittedCamera(100, 200),
    100,
    200,
  );
  expect(markup).toContain('font-size="10.50"');
});

test('annotations wrap multi-word text into stacked lines', () => {
  const markup = buildAnnotations(
    [
      annotationSpec({
        text: 'FOC KNOB',
        left: [60, 100],
        right: [120, 100],
      }),
    ],
    fittedCamera(200, 300),
    200,
    300,
  );
  const lines = [...markup.matchAll(/<tspan x="([\d.-]+)" y="([\d.-]+)">([^<]+)<\/tspan>/g)];
  expect(lines.map((line) => line[3])).toEqual(['FOC', 'KNOB']);
  expect(lines[0][1]).toBe(lines[1][1]);
  expect(Number(lines[1][2]) - Number(lines[0][2])).toBeCloseTo(15.08, 2);
});

test('annotations flip vertically when the preferred direction overflows', () => {
  const markup = buildAnnotations(
    [
      annotationSpec({
        left: [20, 10],
        right: [200, 10],
        prefer: 'right',
        dy: -1,
      }),
    ],
    fittedCamera(400, 120),
    400,
    120,
  );
  expect(markup).toContain(
    'points="200.00,10.00 213.00,23.00 239.00,23.00"',
  );
  expect(markup).toContain('<tspan x="245.50" y="27.55">TEST</tspan>');
});

test('annotations clamp vertically when neither direction fits', () => {
  const markup = buildAnnotations(
    [
      annotationSpec({
        text: 'CLAMP',
        left: [20, 20],
        right: [200, 20],
        prefer: 'right',
        dy: -1,
      }),
    ],
    fittedCamera(400, 30),
    400,
    30,
  );
  expect(markup).toContain(
    'points="200.00,20.00 209.35,10.65 239.00,10.65"',
  );
  expect(markup).toContain('<tspan x="245.50" y="15.20">CLAMP</tspan>');
});

test('annotations escape XML-sensitive characters', () => {
  const markup = buildAnnotations(
    [annotationSpec({text: 'A&B<C>', left: [300, 150], right: [400, 150]})],
    fittedCamera(500, 300),
    500,
    300,
  );
  expect(markup).toContain('>A&amp;B&lt;C&gt;</tspan>');
});

test('annotations return empty markup for empty specs or empty sizes', () => {
  const specs = [annotationSpec()];
  expect(buildAnnotations([], fittedCamera(500, 300), 500, 300)).toBe('');
  expect(buildAnnotations(specs, fittedCamera(500, 300), 0, 300)).toBe('');
  expect(buildAnnotations(specs, fittedCamera(500, 300), 500, 0)).toBe('');
  expect(buildAnnotations(specs, fittedCamera(500, 300), -5, 300)).toBe('');
});

const OLED_SLOTS = [
  {index: 0, layerId: 0, icon: 'A', selected: true},
  {index: 1, layerId: 1, icon: 'B', selected: false},
] as const;

test('OLED page 0 renders slots with selected inversion and icon glyphs', () => {
  const markup = buildOledContent({page: 0, slots: [...OLED_SLOTS]});
  expect(markup).toBe(
    '<g><rect x="549.25" y="111.00" width="33.50" height="33.50" fill="#eef3fb"/>' +
      '<text x="566" y="136.85" text-anchor="middle" font-family="\'HW75 Icons\'" font-size="26" fill="#14161a">A</text></g>' +
      '<g><text x="566" y="170.35" text-anchor="middle" font-family="\'HW75 Icons\'" font-size="26" fill="#eef3fb">B</text></g>',
  );
});

test('OLED page 0 selection and glyphs change the rendered output', () => {
  const selectedFirst = buildOledContent({page: 0, slots: [...OLED_SLOTS]});
  const selectedSecond = buildOledContent({
    page: 0,
    slots: [
      {...OLED_SLOTS[0], selected: false},
      {...OLED_SLOTS[1], selected: true},
    ],
  });
  const otherIcon = buildOledContent({
    page: 0,
    slots: [{...OLED_SLOTS[0], icon: 'C'}],
  });
  expect(selectedSecond).not.toBe(selectedFirst);
  expect(selectedSecond).toContain(
    '<rect x="549.25" y="144.50" width="33.50" height="33.50" fill="#eef3fb"/>',
  );
  expect(otherIcon).toContain('>C</text>');
  expect(otherIcon).not.toContain('>A</text>');
});

test('OLED page 1 renders five bars and a dashed divider', () => {
  const markup = buildOledContent({page: 1});
  expect(markup).toBe(
    '<g>' +
      '<rect x="547.70" y="136" width="4.6" height="84" rx="1.4" fill="none" stroke="#515c70" stroke-width="1"/>' +
      '<rect x="547.70" y="194" width="4.6" height="26" rx="1.4" fill="#eef3fb"/>' +
      '<rect x="555.70" y="136" width="4.6" height="84" rx="1.4" fill="none" stroke="#515c70" stroke-width="1"/>' +
      '<rect x="555.70" y="176" width="4.6" height="44" rx="1.4" fill="#eef3fb"/>' +
      '<rect x="563.70" y="136" width="4.6" height="84" rx="1.4" fill="none" stroke="#515c70" stroke-width="1"/>' +
      '<rect x="563.70" y="150" width="4.6" height="70" rx="1.4" fill="#eef3fb"/>' +
      '<rect x="571.70" y="136" width="4.6" height="84" rx="1.4" fill="none" stroke="#515c70" stroke-width="1"/>' +
      '<rect x="571.70" y="168" width="4.6" height="52" rx="1.4" fill="#eef3fb"/>' +
      '<rect x="579.70" y="136" width="4.6" height="84" rx="1.4" fill="none" stroke="#515c70" stroke-width="1"/>' +
      '<rect x="579.70" y="186" width="4.6" height="34" rx="1.4" fill="#eef3fb"/>' +
      '<line x1="546" y1="138" x2="586" y2="138" stroke="#eef3fb" stroke-width="1" stroke-dasharray="3 2" opacity="0.7"/>' +
      '</g>',
  );
});

test('OLED page 2 renders the face markup', () => {
  const markup = buildOledContent({page: 2});
  expect(markup).toBe(
    '<g transform="translate(-6 -26)" fill="none" stroke="#eef3fb" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M 558 194 L 555 182 L 567 190 Z"/>' +
      '<path d="M 586 194 L 589 182 L 577 190 Z"/>' +
      '<circle cx="572" cy="210" r="20"/>' +
      '<circle cx="565" cy="206" r="2.2" fill="#eef3fb" stroke="none"/>' +
      '<circle cx="579" cy="206" r="2.2" fill="#eef3fb" stroke="none"/>' +
      '<path d="M 563 216 Q 572 224 581 216"/></g>',
  );
});

test('OLED markup differs between the three pages', () => {
  const pages = [
    buildOledContent({page: 0, slots: []}),
    buildOledContent({page: 1}),
    buildOledContent({page: 2}),
  ];
  expect(new Set(pages).size).toBe(3);
});

test('OLED layer clips content to the OLED screen rectangle', () => {
  const content = buildOledContent({page: 2});
  const layer = buildOledLayer(content);
  expect(layer).toBe(
    '<g clip-path="url(#oled-screen-clip)">' +
      '<rect x="543" y="111" width="46" height="134" fill="#14161a"/>' +
      `<g class="dynamic-oled-content">${content}</g></g>`,
  );
});

test('E-Ink layer clips the preview image to the E-Ink screen rectangle', () => {
  const previewUrl = 'blob:http://localhost/preview-1';
  expect(buildEinkLayer(previewUrl)).toBe(
    '<g clip-path="url(#eink-screen-clip)">' +
      '<rect x="440" y="347" width="144" height="333" fill="#ffffff"/>' +
      `<image href="${previewUrl}" x="440" y="347" width="144" height="333" preserveAspectRatio="none" style="image-rendering: pixelated"/></g>`,
  );
});

test('glow layer clips both LED glows to the housing rectangle', () => {
  expect(buildGlowLayer()).toBe(
    `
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
`,
  );
});

const artPath = join(
  import.meta.dir,
  '../src/components/panes/hw75-dynamic-module.svg',
);

test('prepareModuleArt strips the XML declaration and style block', () => {
  const prepared = prepareModuleArt(readFileSync(artPath, 'utf8'));
  expect(prepared.startsWith('<svg')).toBe(true);
  expect(prepared.endsWith('</svg>')).toBe(true);
  expect(prepared).not.toContain('<?xml');
  expect(prepared).not.toContain('<style>');
  expect(prepared).toContain('<clipPath id="oled-screen-clip">');
});

type SvgRect = {x: number; y: number; width: number; height: number};

const readArt = () => readFileSync(artPath, 'utf8');

function rectFromMatch(
  match: RegExpMatchArray | null,
  label: string,
): SvgRect {
  if (!match) throw new Error(`missing SVG ${label}`);
  return {
    x: Number(match[1]),
    y: Number(match[2]),
    width: Number(match[3]),
    height: Number(match[4]),
  };
}

function clipRect(svg: string, id: string): SvgRect {
  return rectFromMatch(
    svg.match(
      new RegExp(
        `<clipPath id="${id}">\\s*<rect x="([\\d.]+)" y="([\\d.]+)" width="([\\d.]+)" height="([\\d.]+)"`,
      ),
    ),
    `clipPath ${id}`,
  );
}

function rectsInGroup(svg: string, id: string): SvgRect[] {
  const start = svg.indexOf(`<g id="${id}">`);
  if (start < 0) throw new Error(`missing SVG group ${id}`);
  const end = svg.indexOf('</g>', start);
  const group = svg.slice(start, end);
  return [
    ...group.matchAll(
      /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g,
    ),
  ].map((match) => rectFromMatch(match, `rect in ${id}`));
}

function circleById(svg: string, id: string) {
  const match = svg.match(
    new RegExp(`<circle id="${id}" cx="([\\d.]+)" cy="([\\d.]+)"`),
  );
  if (!match) throw new Error(`missing SVG circle ${id}`);
  return {cx: Number(match[1]), cy: Number(match[2])};
}

function housingFaceplatePath(svg: string): string {
  const start = svg.indexOf('<g id="housing">');
  const end = svg.indexOf('</g>', start);
  const match = svg
    .slice(start, end)
    .match(/<path d="([^"]+)"[^>]*class="surface line"/);
  if (!match) throw new Error('missing housing faceplate path');
  return match[1];
}

function pathBounds(d: string) {
  const points = [
    ...d.matchAll(
      /[ML] ([\d.]+) ([\d.]+)|A [\d.]+ [\d.]+ 0 0 1 ([\d.]+) ([\d.]+)/g,
    ),
  ].map((match) => ({
    x: Number(match[1] ?? match[3]),
    y: Number(match[2] ?? match[4]),
  }));
  if (points.length === 0) throw new Error('path has no points');
  return {
    minX: Math.min(...points.map((point) => point.x)),
    maxX: Math.max(...points.map((point) => point.x)),
    minY: Math.min(...points.map((point) => point.y)),
    maxY: Math.max(...points.map((point) => point.y)),
  };
}

function expectNear(actual: number, expected: number, tolerance = 0.5) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

test('stage screen, housing, and LED geometry aligns with the SVG art', () => {
  const svg = readArt();
  expect(clipRect(svg, 'oled-screen-clip')).toEqual(STAGE_ART.oledScreen);
  expect(clipRect(svg, 'eink-screen-clip')).toEqual(STAGE_ART.einkScreen);

  const leftLed = circleById(svg, 'led-left');
  const rightLed = circleById(svg, 'led-right');
  expect({x: leftLed.cx, y: leftLed.cy}).toEqual({
    x: STAGE_ART.buttonLeds.left.x,
    y: STAGE_ART.buttonLeds.left.y,
  });
  expect({x: rightLed.cx, y: rightLed.cy}).toEqual({
    x: STAGE_ART.buttonLeds.right.x,
    y: STAGE_ART.buttonLeds.right.y,
  });

  const faceplate = housingFaceplatePath(svg);
  const bounds = pathBounds(faceplate);
  expect(STAGE_ART.housingClip.x).toBeCloseTo(bounds.minX, 2);
  expect(STAGE_ART.housingClip.x + STAGE_ART.housingClip.width).toBeCloseTo(
    bounds.maxX,
    2,
  );
  expect(STAGE_ART.housingClip.y).toBeCloseTo(bounds.minY, 2);
  expect(STAGE_ART.housingClip.y + STAGE_ART.housingClip.height).toBeCloseTo(
    bounds.maxY,
    2,
  );
  const arc = faceplate.match(/A ([\d.]+) ([\d.]+)/);
  if (!arc) throw new Error('missing housing corner arc');
  expect(STAGE_ART.housingClip.rx).toBe(Number(arc[1]));
});

test('annotation anchors align with named SVG art features', () => {
  const svg = readArt();

  const knob = rectsInGroup(svg, 'knob');
  const rim = knob[0];
  const drum = knob[2];
  expect(STAGE_ANCHORS.focKnob.left[0]).toBe(rim.x);
  expectNear(STAGE_ANCHORS.focKnob.right[0], drum.x + drum.width);
  expectNear(STAGE_ANCHORS.focKnob.left[1], drum.y + drum.height / 2);
  expect(STAGE_ANCHORS.focKnob.right[1]).toBe(
    STAGE_ANCHORS.focKnob.left[1],
  );

  const knobStart = svg.indexOf('<g id="knob">');
  const seam = svg
    .slice(knobStart)
    .match(/<line x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"/);
  if (!seam) throw new Error('missing knob seam line');
  expectNear(STAGE_ANCHORS.focKnobRgb.left[0], Number(seam[1]));
  expectNear(STAGE_ANCHORS.focKnobRgb.right[0], drum.x + drum.width);
  expect(STAGE_ANCHORS.focKnobRgb.left[1]).toBeGreaterThanOrEqual(drum.y);
  expect(STAGE_ANCHORS.focKnobRgb.left[1]).toBeLessThanOrEqual(
    drum.y + drum.height,
  );

  const shroud = rectsInGroup(svg, 'oled')[0];
  expectNear(STAGE_ANCHORS.oled.left[0], shroud.x);
  expectNear(STAGE_ANCHORS.oled.right[0], shroud.x + shroud.width);
  expectNear(STAGE_ANCHORS.oled.left[1], shroud.y + shroud.height / 2);

  const armor = rectsInGroup(svg, 'button-armor')[0];
  const leftLed = circleById(svg, 'led-left');
  expect(STAGE_ANCHORS.buttons.left[0]).toBe(armor.x);
  expectNear(STAGE_ANCHORS.buttons.right[0], armor.x + armor.width);
  expect(STAGE_ANCHORS.buttons.left[1]).toBe(leftLed.cy);

  const pill = rectsInGroup(svg, 'pill')[0];
  expect(STAGE_ANCHORS.indicator.left[0]).toBe(pill.x);
  expectNear(STAGE_ANCHORS.indicator.right[0], pill.x + pill.width);
  expectNear(STAGE_ANCHORS.indicator.left[1], pill.y + pill.height / 2);

  const einkRects = rectsInGroup(svg, 'eink');
  const bezel = einkRects[0];
  const einkScreen = einkRects[1];
  expect(STAGE_ANCHORS.eink.left[0]).toBe(bezel.x);
  expectNear(STAGE_ANCHORS.eink.right[0], bezel.x + bezel.width);
  expectNear(
    STAGE_ANCHORS.eink.left[1],
    einkScreen.y + einkScreen.height / 2,
  );

  const bounds = pathBounds(housingFaceplatePath(svg));
  expect(STAGE_ANCHORS.swd.left[0]).toBe(bounds.minX);
  expect(STAGE_ANCHORS.swd.right[0]).toBe(bounds.maxX);
  expect(STAGE_ANCHORS.swd.left[1]).toBeGreaterThan(bounds.minY);
  expect(STAGE_ANCHORS.swd.left[1]).toBeLessThan(bounds.maxY);
});
