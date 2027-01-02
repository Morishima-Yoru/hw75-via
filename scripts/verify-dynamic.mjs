#!/usr/bin/env node
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import zlib from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const near = (a, b, tolerance = 2) => Math.abs(a - b) <= tolerance;

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const {port} = server.address();
      server.close(() => resolve(port));
    });
  });
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean);
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) throw new Error('Chrome not found. Set CHROME_PATH.');
  return found;
}

function writeHidProfile(userData, originKey) {
  fs.mkdirSync(path.join(userData, 'Default'), {recursive: true});
  const prefSrc = path.join(
    os.homedir(),
    'AppData',
    'Local',
    'Google',
    'Chrome',
    'User Data',
    'Default',
    'Preferences',
  );
  if (!fs.existsSync(prefSrc)) {
    throw new Error(`Chrome Preferences not found: ${prefSrc}`);
  }
  const src = JSON.parse(fs.readFileSync(prefSrc, 'utf8'));
  const grants = src.profile?.content_settings?.exceptions?.hid_chooser_data ?? {};
  const entry =
    grants[originKey] ??
    Object.values(grants).find((value) =>
      value?.setting?.['chosen-objects']?.some(
        (object) => object.name === 'HW-75 Dynamic',
      ),
    );
  if (!entry) {
    throw new Error(
      'No HW-75 Dynamic WebHID grant found. Connect it once in Chrome on http://localhost and allow HID access.',
    );
  }
  fs.writeFileSync(
    path.join(userData, 'Default', 'Preferences'),
    JSON.stringify({
      profile: {
        content_settings: {exceptions: {hid_chooser_data: {[originKey]: entry}}},
      },
    }),
  );
}

function writePng(filePath) {
  const width = 16;
  const height = 16;
  const crcTable = Array.from({length: 256}, (_, index) => {
    let crc = index;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    return crc >>> 0;
  });
  const crc32 = (buffer) => {
    let crc = 0xffffffff;
    for (const byte of buffer) {
      crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([length, body, crc]);
  };
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1);
    for (let x = 0; x < width; x++) {
      const offset = row + 1 + x * 4;
      const value = x < width / 2 ? 0 : 255;
      raw[offset] = value;
      raw[offset + 1] = value;
      raw[offset + 2] = value;
      raw[offset + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  fs.writeFileSync(
    filePath,
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', zlib.deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

async function waitForHttp(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, {headers: {Accept: 'text/html'}});
      if (response.ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const devPort = await freePort();
const cdpPort = await freePort();
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'hw75-verify-'));
const pngPath = path.join(userData, 'hw75-eink-test.png');
const originKey = `http://localhost:${devPort},*`;
writeHidProfile(userData, originKey);
writePng(pngPath);

const VITE_LOG_LIMIT = 4000;
let viteLog = '';
const viteProc = spawn(
  process.execPath,
  [
    path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'),
    '--force',
    '--port',
    String(devPort),
    '--strictPort',
  ],
  {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    // vite.config.ts enables server.open; keep automated runs browser-window-free.
    env: {...process.env, BROWSER: 'none'},
  },
);
const collectViteLog = (chunk) => {
  viteLog = (viteLog + chunk.toString()).slice(-VITE_LOG_LIMIT);
};
viteProc.stdout.on('data', collectViteLog);
viteProc.stderr.on('data', collectViteLog);

let chromeProc;
let ws;
const results = {failures: [], errors: []};
const check = (name, condition, detail) => {
  if (!condition) results.failures.push({name, detail});
};

try {
  await waitForHttp(`http://localhost:${devPort}/dynamic`);
  const chrome = findChrome();
  chromeProc = spawn(
    chrome,
    [
      '--headless=new',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userData}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--disable-extensions',
      '--disable-gpu',
      '--window-size=1440,960',
      '--hide-scrollbars',
      'about:blank',
    ],
    {stdio: 'ignore'},
  );
  await waitForHttp(`http://127.0.0.1:${cdpPort}/json/version`, 60000);
  const target = await fetch(
    `http://127.0.0.1:${cdpPort}/json/new?about:blank`,
    {method: 'PUT'},
  ).then((response) => response.json());
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });

  let nextId = 0;
  const pending = new Map();
  const consoleErrors = [];
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const {resolve, reject} = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    } else if (
      message.method === 'Runtime.consoleAPICalled' &&
      ['error', 'warning'].includes(message.params.type)
    ) {
      consoleErrors.push(
        message.params.args
          .map((arg) => arg.value ?? arg.description ?? '')
          .join(' '),
      );
    } else if (message.method === 'Runtime.exceptionThrown') {
      consoleErrors.push(
        'EXCEPTION: ' + (message.params.exceptionDetails?.text ?? 'exception'),
      );
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, {resolve, reject});
      ws.send(JSON.stringify({id, method, params}));
    });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('DOM.enable');
  const evaluate = async (expression) => {
    const response = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (response.exceptionDetails) {
      throw new Error(
        'eval failed: ' + JSON.stringify(response.exceptionDetails),
      );
    }
    return response.result.value;
  };
  const waitUntil = async (fn, timeoutMs = 15000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await fn().catch(() => false)) return true;
      await sleep(200);
    }
    return false;
  };
  const navigate = async (route = '/dynamic') => {
    await send('Page.navigate', {url: `http://localhost:${devPort}${route}`});
    await sleep(500);
    const connected = await waitUntil(() =>
      evaluate(`!!document.querySelector('[role="tab"]:not(:disabled)')`),
    );
    check('WebHID connection', connected);
    await sleep(900);
  };
  const clickByText = async (selector, text) => {
    const clicked = await evaluate(`(() => {
      const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
        .find((node) => (node.innerText || '').trim() === ${JSON.stringify(text)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!clicked) throw new Error(`Element not found: ${selector} ${text}`);
  };
  const clickPoint = async (x, y) => {
    await send('Input.dispatchMouseEvent', {type: 'mouseMoved', x, y});
    await send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
    await send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });
  };
  const dragMouse = async (fromX, fromY, toX, toY, steps = 2) => {
    await send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: fromX,
      y: fromY,
    });
    await send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: fromX,
      y: fromY,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
    await send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: toX,
      y: toY,
      button: 'left',
      buttons: 1,
    });
    await sleep(100);
    if (steps > 2) {
      await send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: toX,
        y: toY,
        button: 'left',
        buttons: 1,
      });
    }
    await send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: toX,
      y: toY,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });
  };

  await navigate();
  results.initial = await evaluate(`(() => ({
    heading: document.querySelector('h2')?.innerText ?? '',
    tabs: [...document.querySelectorAll('[role="tab"]')].map((el) => ({label: el.getAttribute('aria-label'), disabled: el.disabled})),
    hasDiagram: !!document.querySelector('.dynamic-art svg'),
    status: document.body.innerText.includes('Connected · HW-75 Dynamic'),
  }))()`);
  check('initial heading is Device', results.initial.heading === 'Device');
  check(
    'six enabled tabs',
    results.initial.tabs.length === 6 &&
      results.initial.tabs.every((tab) => !tab.disabled),
    results.initial.tabs,
  );
  check('diagram present', results.initial.hasDiagram);
  check('connected status', results.initial.status);

  const expectedSections = {
    'E-Ink': ['E-INK'],
    RGB: ['FOC KNOB', 'BUTTONS', 'INDICATOR'],
    Knob: ['FOC KNOB'],
    Screen: ['OLED'],
    Settings: ['OLED', 'BUTTONS', 'INDICATOR'],
    Device: ['FOC KNOB', 'OLED', 'BUTTONS', 'SWD', 'INDICATOR', 'E-INK'],
  };
  results.sections = {};
  for (const [label, needles] of Object.entries(expectedSections)) {
    await clickByText('[role="tab"]', label.toUpperCase());
    await sleep(1050);
    const snapshot = await evaluate(`(() => ({
      heading: document.querySelector('h2')?.innerText ?? '',
      annotations: (document.querySelector('#dynamic-annotations')?.textContent ?? '').toUpperCase(),
      annotationNodes: document.querySelector('#dynamic-annotations')?.children.length ?? 0,
      transform: document.querySelector('#module')?.style.transform ?? '',
      hasOledLive: !!document.querySelector('#dynamic-oled-live'),
      hasEinkLive: !!document.querySelector('#dynamic-eink-live'),
    }))()`);
    const annotationsOk = needles.every((needle) =>
      snapshot.annotations.includes(needle),
    );
    results.sections[label] = {...snapshot, annotationsOk};
    check(`${label} heading`, snapshot.heading === label, snapshot.heading);
    check(`${label} annotations`, annotationsOk, snapshot.annotations);
    check(`${label} live layers`, snapshot.hasOledLive && snapshot.hasEinkLive);
    check(`${label} camera transform`, snapshot.transform.length > 0);
  }

  await clickByText('[role="tab"]', 'DEVICE');
  await sleep(400);
  const splitBefore = await evaluate(`(() => {
    const sep = document.querySelector('[role="separator"]');
    const pane = sep.previousElementSibling;
    const area = sep.parentElement;
    const rect = sep.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      paneWidth: pane.getBoundingClientRect().width,
      areaWidth: area.getBoundingClientRect().width,
    };
  })()`);
  const dragX = splitBefore.x - 140;
  await dragMouse(splitBefore.x, splitBefore.y, dragX, splitBefore.y);
  await sleep(300);
  const splitAfterDrag = await evaluate(`(() => ({
    paneWidth: document.querySelector('[role="separator"]').previousElementSibling.getBoundingClientRect().width,
    stored: localStorage.getItem('hw75-dynamic:split-width'),
  }))()`);
  check(
    'split drag resizes pane',
    near(splitAfterDrag.paneWidth, splitBefore.paneWidth - 140, 10),
    {splitBefore: splitBefore.paneWidth, splitAfterDrag},
  );
  const expectedDefault = Math.min(
    Math.max(340, splitBefore.areaWidth - 340),
    Math.max(340, splitBefore.areaWidth * 0.52),
  );
  await evaluate(`document.querySelector('[role="separator"]').focus()`);
  await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37, nativeVirtualKeyCode: 37});
  await send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37, nativeVirtualKeyCode: 37});
  await sleep(200);
  const splitAfterArrow = await evaluate(`document.querySelector('[role="separator"]').previousElementSibling.getBoundingClientRect().width`);
  check('split ArrowLeft shrinks pane', splitAfterArrow < splitAfterDrag.paneWidth, {splitAfterArrow, splitAfterDrag});
  await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Home', code: 'Home', windowsVirtualKeyCode: 36, nativeVirtualKeyCode: 36});
  await send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Home', code: 'Home', windowsVirtualKeyCode: 36, nativeVirtualKeyCode: 36});
  await sleep(200);
  const splitAfterHome = await evaluate(`document.querySelector('[role="separator"]').previousElementSibling.getBoundingClientRect().width`);
  check('split Home resets', near(splitAfterHome, expectedDefault, 3), {splitAfterHome, expectedDefault});
  await dragMouse(splitBefore.x, splitBefore.y, dragX, splitBefore.y);
  await sleep(250);
  const storedBeforeReload = await evaluate(`localStorage.getItem('hw75-dynamic:split-width')`);
  await navigate();
  const splitAfterReload = await evaluate(`(() => ({
    paneWidth: document.querySelector('[role="separator"]').previousElementSibling.getBoundingClientRect().width,
    stored: localStorage.getItem('hw75-dynamic:split-width'),
  }))()`);
  check('split width persists', splitAfterReload.stored === storedBeforeReload && near(splitAfterReload.paneWidth, Number(storedBeforeReload), 3), {storedBeforeReload, splitAfterReload});
  results.split = {splitBefore, splitAfterDrag, splitAfterArrow, splitAfterHome, splitAfterReload};

  await clickByText('[role="tab"]', 'E-INK');
  await sleep(900);
  const document = await send('DOM.getDocument', {depth: -1});
  const inputNode = await send('DOM.querySelector', {nodeId: document.root.nodeId, selector: 'input[type=file]'});
  if (!inputNode.nodeId) throw new Error('E-Ink file input not found');
  await send('DOM.setFileInputFiles', {nodeId: inputNode.nodeId, files: [pngPath]});
  await sleep(1400);
  results.eink = await evaluate(`(() => {
    const keys = Object.keys(localStorage).filter((key) => key.startsWith('hw75-dynamic:eink'));
    const value = keys[0] ? JSON.parse(localStorage.getItem(keys[0])) : null;
    return {
      keys,
      fileName: value?.fileName ?? null,
      hasPixels: typeof value?.pixels === 'string' && value.pixels.length > 0,
      showsFileName: document.body.innerText.includes('hw75-eink-test.png'),
      einkLiveOpacity: document.querySelector('#dynamic-eink-live')?.style.opacity ?? null,
      alerts: [...document.querySelectorAll('[role="alert"]')].map((el) => el.innerText),
    };
  })()`);
  check('E-Ink memory saved', results.eink.fileName === 'hw75-eink-test.png' && results.eink.hasPixels, results.eink);
  check('E-Ink live preview visible', results.eink.einkLiveOpacity === '1');
  await navigate();
  await clickByText('[role="tab"]', 'E-INK');
  await waitUntil(
    () =>
      evaluate(`(() => {
        const image = document.querySelector('#dynamic-eink-live image');
        return (
          (!!image && (image.getAttribute('href') ?? '').startsWith('data:image/png')) ||
          document.body.innerText.includes('Image on device') ||
          document.body.innerText.includes('hw75-eink-test.png')
        );
      })()`),
    5000,
  );
  const einkReload = await evaluate(`(() => {
    const image = document.querySelector('#dynamic-eink-live image');
    return {
      showsFileName: document.body.innerText.includes('hw75-eink-test.png'),
      showsImageOnDevice: document.body.innerText.includes('Image on device'),
      einkLiveOpacity: document.querySelector('#dynamic-eink-live')?.style.opacity ?? null,
      hasPreviewImage: !!image && (image.getAttribute('href') ?? '').startsWith('data:image/png'),
      alerts: [...document.querySelectorAll('[role="alert"]')].map((el) => el.innerText),
    };
  })()`);
  check(
    'E-Ink restores after reload',
    (einkReload.showsFileName || einkReload.showsImageOnDevice) &&
      einkReload.einkLiveOpacity === '1' &&
      einkReload.hasPreviewImage,
    einkReload,
  );
  results.eink.afterReload = einkReload;

  if (process.env.VERIFY_EINK_UPLOAD === '1') {
    const uploadDocument = await send('DOM.getDocument', {depth: -1});
    const uploadInput = await send('DOM.querySelector', {
      nodeId: uploadDocument.root.nodeId,
      selector: 'input[type=file]',
    });
    if (!uploadInput.nodeId) throw new Error('E-Ink file input not found');
    await send('DOM.setFileInputFiles', {nodeId: uploadInput.nodeId, files: [pngPath]});
    await sleep(1400);
    await clickByText('button', 'Upload Image');
    let uploaded = false;
    for (let attempt = 0; attempt < 40; attempt++) {
      await sleep(500);
      uploaded = await evaluate(`document.body.innerText.includes('Uploaded') && !document.body.innerText.includes('Uploading image to the E-Ink panel')`);
      if (uploaded) break;
    }
    const uploadAlerts = await evaluate(`[...document.querySelectorAll('[role="alert"]')].map((el) => el.innerText)`);
    check('E-Ink upload completes', uploaded, {uploadAlerts});
    await evaluate(`(() => {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('hw75-dynamic:eink')) localStorage.removeItem(key);
      }
      return true;
    })()`);
    await navigate();
    await clickByText('[role="tab"]', 'E-INK');
    await sleep(1500);
    const deviceReadback = await evaluate(`(() => {
      const image = document.querySelector('#dynamic-eink-live image');
      const button = [...document.querySelectorAll('button')]
        .find((node) => node.innerText.trim() === 'Upload Image');
      return {
        showsImageOnDevice: document.body.innerText.includes('Image on device'),
        einkLiveOpacity: document.querySelector('#dynamic-eink-live')?.style.opacity ?? null,
        hasPreviewImage: !!image && (image.getAttribute('href') ?? '').startsWith('data:image/png'),
        uploadDisabled: button?.disabled ?? null,
        alerts: [...document.querySelectorAll('[role="alert"]')].map((el) => el.innerText),
      };
    })()`);
    check(
      'E-Ink device state restores without local source',
      deviceReadback.showsImageOnDevice &&
        deviceReadback.einkLiveOpacity === '1' &&
        deviceReadback.hasPreviewImage &&
        deviceReadback.uploadDisabled === true &&
        deviceReadback.alerts.length === 0,
      deviceReadback,
    );
    results.eink.deviceReadback = deviceReadback;
  }

  await clickByText('[role="tab"]', 'RGB');
  await sleep(700);
  const setRgbSpeed = async (value) => evaluate(`(() => {
    const rows = [...document.querySelectorAll('div')].filter((el) =>
      el.children.length >= 2 &&
      (el.children[0]?.innerText || '').trim() === 'Speed' &&
      el.querySelector('input[type=range]'));
    const input = rows[0]?.querySelector('input[type=range]');
    if (!input) return null;
    const before = input.value;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(String(value))});
    input.dispatchEvent(new Event('input', {bubbles: true}));
    input.dispatchEvent(new Event('change', {bubbles: true}));
    return before;
  })()`);
  const originalSpeed = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('div')].filter((el) =>
      el.children.length >= 2 &&
      (el.children[0]?.innerText || '').trim() === 'Speed' &&
      el.querySelector('input[type=range]'));
    return rows[0]?.querySelector('input[type=range]')?.value ?? null;
  })()`);
  await setRgbSpeed(5);
  await sleep(500);
  const readRgbSpeed = () => evaluate(`(() => {
    const rows = [...document.querySelectorAll('div')].filter((el) =>
      el.children.length >= 2 &&
      (el.children[0]?.innerText || '').trim() === 'Speed' &&
      el.querySelector('input[type=range]'));
    return rows[0]?.querySelector('input[type=range]')?.value ?? null;
  })()`);
  const rgbAfterSet = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('div')].filter((el) =>
      el.children.length >= 2 &&
      (el.children[0]?.innerText || '').trim() === 'Speed' &&
      el.querySelector('input[type=range]'));
    const keys = Object.keys(localStorage).filter((key) => key.startsWith('hw75-dynamic:rgb-speed'));
    return {
      value: rows[0]?.querySelector('input[type=range]')?.value ?? null,
      keys,
      stored: keys[0] ? localStorage.getItem(keys[0]) : null,
    };
  })()`);
  check('RGB speed updates', rgbAfterSet.value === '5', rgbAfterSet);
  await navigate();
  await clickByText('[role="tab"]', 'RGB');
  await sleep(700);
  const rgbReload = await readRgbSpeed();
  check('RGB speed persists', rgbReload === '5', rgbReload);
  if (originalSpeed !== null && originalSpeed !== '5') {
    await setRgbSpeed(originalSpeed);
    await sleep(300);
  }
  results.rgb = {originalSpeed, rgbAfterSet, rgbReload};

  const splitState = await evaluate(`(() => {
    const sep = document.querySelector('[role="separator"]');
    const pane = sep.previousElementSibling;
    const sepRect = sep.getBoundingClientRect();
    const paneRect = pane.getBoundingClientRect();
    return {
      sepX: sepRect.left + sepRect.width / 2,
      sepY: sepRect.top + sepRect.height / 2,
      paneLeft: paneRect.left,
      paneWidth: paneRect.width,
    };
  })()`);
  await dragMouse(splitState.sepX, splitState.sepY, splitState.paneLeft + 363.5, splitState.sepY);
  await sleep(500);
  const colorThumb = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('div')].filter((el) =>
      el.children.length >= 2 && (el.children[0]?.innerText || '').trim() === 'Color');
    const row = rows[0];
    const thumb = row?.querySelector('div[style*="background"]');
    if (!row || !thumb) return null;
    row.scrollIntoView({block: 'center'});
    const r = thumb.getBoundingClientRect();
    const sep = document.querySelector('[role="separator"]');
    const pane = sep?.previousElementSibling.getBoundingClientRect();
    const sepRect = sep?.getBoundingClientRect();
    return {
      x: r.left + r.width / 2,
      y: r.top + r.height / 2,
      paneWidth: pane?.width ?? null,
      sepX: sepRect ? sepRect.left + sepRect.width / 2 : null,
      sepY: sepRect ? sepRect.top + sepRect.height / 2 : null,
    };
  })()`);
  if (!colorThumb) throw new Error('RGB color swatch not found');
  await sleep(200);
  await clickPoint(colorThumb.x, colorThumb.y);
  await sleep(500);
  const colorPicker = await evaluate(`(() => {
    const hex = [...document.querySelectorAll('input[type="text"]')]
      .find((el) => el.value.startsWith('#') && el.getBoundingClientRect().width > 100);
    if (!hex) return {found: false};
    const popup = hex.parentElement?.parentElement;
    const r = popup.getBoundingClientRect();
    const scroll = document.querySelector('[data-dynamic-controls-scroll]').getBoundingClientRect();
    const center = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const cs = getComputedStyle(popup);
    const withinViewport = r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    const withinScroll =
      r.left >= scroll.left - 1 && r.right <= scroll.right + 1 &&
      r.top >= scroll.top - 1 && r.bottom <= scroll.bottom + 1;
    return {
      found: true,
      position: cs.position,
      visibility: cs.visibility,
      withinViewport,
      withinScroll,
      hitInside: !!center && popup.contains(center),
      popupRect: {x: r.left, y: r.top, w: r.width, h: r.height},
      scrollRect: {x: scroll.left, y: scroll.top, w: scroll.width, h: scroll.height},
      paneWidth: document.querySelector('[role="separator"]')?.previousElementSibling.getBoundingClientRect().width ?? null,
    };
  })()`);
  check(
    'RGB color picker opens visibly in a narrow pane',
    colorPicker.found &&
      colorPicker.position === 'fixed' &&
      colorPicker.visibility === 'visible' &&
      colorPicker.withinViewport &&
      colorPicker.withinScroll &&
      colorPicker.hitInside &&
      colorThumb.paneWidth !== null &&
      colorThumb.paneWidth <= 380 &&
      colorThumb.paneWidth >= 340 &&
      near(colorPicker.paneWidth, colorThumb.paneWidth, 1),
    colorPicker,
  );
  results.rgb.colorPicker = colorPicker;
  const closePoint = await evaluate(`(() => {
    const r = document.querySelector('h2').getBoundingClientRect();
    return {x: r.left + r.width / 2, y: r.top + r.height / 2};
  })()`);
  await clickPoint(closePoint.x, closePoint.y);
  await sleep(300);
  const pickerClosed = await evaluate(`![...document.querySelectorAll('input[type="text"]')]
    .some((el) => el.value.startsWith('#') && el.getBoundingClientRect().width > 100)`);
  check('RGB color picker closes on outside click', pickerClosed);
  await sleep(100);
  await dragMouse(
    colorThumb.sepX,
    colorThumb.sepY,
    splitState.sepX,
    splitState.sepY,
  );
  await sleep(400);
  const splitRestored = await evaluate(
    `document.querySelector('[role="separator"]').previousElementSibling.getBoundingClientRect().width`,
  );
  check(
    'split width restores after narrow RGB check',
    near(splitRestored, splitState.paneWidth, 5),
    {splitRestored, before: splitState.paneWidth},
  );

  const rowTexts = () =>
    evaluate(`(() => ({
      rows: [...document.querySelectorAll('[draggable="true"]')].map((el) => el.innerText.replace(/\\s+/g, ' ').trim()),
      alerts: [...document.querySelectorAll('[role="alert"]')].map((el) => el.innerText),
    }))()`);
  const findRow = async (text) =>
    evaluate(`(() => {
      const el = [...document.querySelectorAll('[draggable="true"]')]
        .find((node) => node.innerText.includes(${JSON.stringify(text)}));
      if (!el) return null;
      el.scrollIntoView({block: 'center'});
      const rect = el.getBoundingClientRect();
      return {x: rect.left + rect.width / 2, top: rect.top, bottom: rect.bottom};
    })()`);
  const dragRow = async (fromText, toText, after) => {
    const from = await findRow(fromText);
    const to = await findRow(toText);
    if (!from || !to) throw new Error(`Drag row missing: ${fromText} -> ${toText}`);
    await evaluate(`(() => {
      const el = [...document.querySelectorAll('[draggable="true"]')]
        .find((node) => node.innerText.includes(${JSON.stringify(fromText)}));
      el.dispatchEvent(new DragEvent('dragstart', {bubbles: true, cancelable: true, dataTransfer: new DataTransfer()}));
      return true;
    })()`);
    await sleep(150);
    const y = after ? to.bottom - 2 : to.top + 2;
    await evaluate(`(() => {
      const el = [...document.querySelectorAll('[draggable="true"]')]
        .find((node) => node.innerText.includes(${JSON.stringify(toText)}));
      const options = {bubbles: true, cancelable: true, dataTransfer: new DataTransfer(), clientY: ${y}};
      el.dispatchEvent(new DragEvent('dragover', options));
      el.dispatchEvent(new DragEvent('drop', options));
      el.dispatchEvent(new DragEvent('dragend', {bubbles: true, cancelable: true, dataTransfer: new DataTransfer()}));
      return true;
    })()`);
    await sleep(800);
  };
  const selectedStyleText = () =>
    evaluate(`(() => {
      const input = document.querySelector('input[role="combobox"]');
      if (!input) return null;
      let el = input.parentElement;
      for (let i = 0; i < 4 && el; i++) {
        const text = (el.innerText || '').trim();
        if (text) return text;
        el = el.parentElement;
      }
      return null;
    })()`);
  const selectStyle = async (wanted) => {
    const rect = await evaluate(`(() => {
      const input = document.querySelector('input[role="combobox"]');
      if (!input) return null;
      input.scrollIntoView({block: 'center'});
      const r = input.getBoundingClientRect();
      return {x: r.left + r.width / 2, y: r.top + r.height / 2};
    })()`);
    if (!rect) return false;
    await clickPoint(rect.x, rect.y);
    await sleep(300);
    const options = await evaluate(`[...document.querySelectorAll('[role="option"]')].map((el) => {
      const r = el.getBoundingClientRect();
      return {text: el.innerText, selected: el.getAttribute('aria-selected') === 'true', x: r.left + r.width / 2, y: r.top + r.height / 2};
    })`);
    const target = wanted
      ? options.find((option) => option.text === wanted)
      : options.find((option) => !option.selected);
    if (!target) return false;
    await clickPoint(target.x, target.y);
    await sleep(800);
    return true;
  };

  await clickByText('[role="tab"]', 'SCREEN');
  await sleep(1000);
  const screenBefore = await rowTexts();
  const screenRows = screenBefore.rows;
  if (screenRows.length >= 3) {
    const first = screenRows[0].replace('⋮⋮ ', '');
    const second = screenRows[1].replace('⋮⋮ ', '');
    const third = screenRows[2].replace('⋮⋮ ', '');
    await dragRow(first, third, true);
    const after = await rowTexts();
    check('Screen layout reorders', after.rows[0].includes(second) && after.rows[2].includes(first), after.rows);
    await dragRow(first, second, false);
    const restored = await rowTexts();
    check('Screen layout restores', restored.rows[0].includes(first) && restored.rows[1].includes(second), restored.rows);
  }
  const styleBefore = await selectedStyleText();
  let styleAfter = null;
  if (styleBefore && (await selectStyle(null))) {
    styleAfter = await selectedStyleText();
    check('VU style changes', styleAfter !== styleBefore, {styleBefore, styleAfter});
    await selectStyle(styleBefore);
    const styleRestored = await selectedStyleText();
    check('VU style restores', styleRestored === styleBefore, {styleRestored, styleBefore});
  }
  results.screen = {screenBefore, styleBefore, styleAfter};

  await clickByText('[role="tab"]', 'KNOB');
  await sleep(1000);
  const knobBefore = await rowTexts();
  if (knobBefore.rows.length >= 2) {
    const first = knobBefore.rows[0].replace('⋮⋮ ', '');
    const second = knobBefore.rows[1].replace('⋮⋮ ', '');
    await dragRow(first, second, true);
    const after = await rowTexts();
    check('Knob layout reorders', after.rows[0].includes(second) && after.rows[1].includes(first), after.rows);
    await dragRow(first, second, false);
    const restored = await rowTexts();
    check('Knob layout restores', restored.rows[0].includes(first) && restored.rows[1].includes(second), restored.rows);
  }
  results.knob = {knobBefore};

  await clickByText('button', 'Disconnect');
  await sleep(1000);
  results.disconnect = await evaluate(`(() => ({
    bodyHasDisconnected: document.body.innerText.includes('HW-75 Dynamic disconnected.'),
    tabsDisabled: [...document.querySelectorAll('[role="tab"]')].map((el) => el.disabled),
    hasDiagram: !!document.querySelector('.dynamic-art svg'),
    annotations: document.querySelector('#dynamic-annotations')?.textContent ?? '',
  }))()`);
  check('disconnect text', results.disconnect.bodyHasDisconnected);
  check('disconnect disables tabs', results.disconnect.tabsDisabled.every(Boolean), results.disconnect.tabsDisabled);
  check('diagram remains on disconnect', results.disconnect.hasDiagram);

  results.errors = consoleErrors.filter((line) => {
    const text = String(line);
    return !text.startsWith('strict mode:') && !text.startsWith('DEPRECATED:');
  });
  check('no console errors', results.errors.length === 0, results.errors);
  console.log(JSON.stringify(results, null, 2));
  if (results.failures.length > 0) process.exitCode = 1;
} catch (error) {
  results.failure = String(error?.stack ?? error);
  console.log(JSON.stringify(results, null, 2));
  process.exitCode = 1;
} finally {
  try {
    ws?.close();
  } catch {}
  try {
    chromeProc?.kill();
  } catch {}
  try {
    viteProc.kill();
  } catch {}
  await sleep(500);
  if (viteProc.exitCode === null) {
    try {
      viteProc.kill('SIGKILL');
    } catch {}
  }
  try {
    fs.rmSync(userData, {recursive: true, force: true});
  } catch {}
  if (viteLog && results.failures?.length > 0) {
    console.error('Vite log tail:\n' + viteLog);
  }
}
