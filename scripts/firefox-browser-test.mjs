import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { unzipSync, zipSync } from 'fflate';
import { firefoxDist } from './artifacts.mjs';

const run = promisify(execFile);
const { PV_GECKODRIVER = 'geckodriver', PV_ADB = 'adb', PV_ANDROID_SERIAL: serial, PV_FIREFOX: binary,
  PV_ANDROID_PACKAGE: androidPackage = 'org.mozilla.fenix' } = process.env;
assert(!serial || /^[\w.:-]+$/.test(serial));
assert(/^[\w.]+$/.test(androidPackage));
const manifest = JSON.parse(await readFile(resolve(firefoxDist, 'manifest.json'), 'utf8'));
const build = resolve(`dist/pureview-${manifest.version}-firefox-android.xpi`);
const modelFault = process.env.PV_GECKO_MODEL_FAULT === '1';
let addon = build;
if (modelFault) {
  const files = unzipSync(await readFile(build));
  const script = `
    const originalFetch = globalThis.fetch.bind(globalThis);
    let rejectedModelReads = 0;
    globalThis.fetch = (input, ...args) => {
      if (String(input).endsWith('/model/nudenet-320n.onnx') && rejectedModelReads++ < 2) {
        return Promise.reject(new Error('Simulated local model load failure'));
      }
      return originalFetch(input, ...args);
    };
  `;
  files['inference-worker.js'] = Buffer.concat([Buffer.from(script), files['inference-worker.js']]);
  await mkdir('.cache', { recursive: true });
  addon = resolve('.cache/pureview-model-recovery-test.xpi');
  await writeFile(addon, zipSync(files));
}
const geckoId = manifest.browser_specific_settings.gecko.id;
const uuid = '7415a875-6a27-46e0-b23c-128898867dc9';
const photos = JSON.parse(await readFile('test/assets/strict/samples.json', 'utf8'));
const fixtures = new Map(await Promise.all(photos.map(async ({ file }) => [file, await readFile(`test/assets/strict/${file}`)])));
fixtures.set('runner.jpg', await readFile('test/assets/runner.jpg'));
let interruptedRequests = 0;
let networkRecovered = false;
if (process.env.PV_STRICT_REPORTED) {
  const [reported] = JSON.parse(await readFile('test/reported-samples.json', 'utf8'));
  photos.push(reported);
  fixtures.set(reported.file, await readFile(process.env.PV_STRICT_REPORTED));
}

function listen(server) {
  return new Promise((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', () => done(server.address().port)); });
}

const fixture = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const file = url.searchParams.get('file') ?? 'runner.jpg';
  const image = fixtures.get(file);
  if (!image) return res.writeHead(404).end();
  if (url.pathname === '/photo.jpg') {
    if (url.searchParams.has('interrupted') && ++interruptedRequests > 1 && !networkRecovered) {
      return res.writeHead(503, { 'Cache-Control': 'no-store' }).end();
    }
    if (url.searchParams.has('slow')) await delay(850);
    return res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' }).end(image);
  }
  const src = `/photo.jpg?file=${encodeURIComponent(file)}${url.searchParams.has('fast') ? '' : '&amp;slow=1'}${url.searchParams.has('interrupted') ? '&amp;interrupted=1' : ''}`;
  const body = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>body{margin:0}img{display:block;max-width:100%;max-height:620px}</style>
    <img id="photo" width="300" src="${src}" alt="Test photograph"><div style="height:150vh"></div><div id="dynamic"></div>
    <script>
    window.approvals = [];
    const target = document.querySelector('img');
    target.addEventListener('load', () => { window.imageLoadedAt = performance.now(); });
    const sample = () => { const state = target.getAttribute('data-pureview-image'); if (state === 'clear' || state === 'masked') {
      if (!window.approvals.length) window.approvals.push(performance.now());
    }};
    new MutationObserver(sample).observe(target,{attributes:true,attributeFilter:['data-pureview-image']});
    </script>`;
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(body);
});
const fixturePort = await listen(fixture);
const probe = createServer();
const port = await listen(probe);
await new Promise((done) => probe.close(done));

const adb = async (...args) => (await run(PV_ADB, ['-s', serial, ...args], { timeout: 90_000 })).stdout.trim();
const driver = spawn(PV_GECKODRIVER, ['--port', String(port), '--allow-system-access'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
let driverLog = '';
let driverError;
driver.on('error', (error) => { driverError = error; });
driver.stderr.on('data', (chunk) => { driverLog = (driverLog + chunk).slice(-8000); });
const endpoint = `http://127.0.0.1:${port}`;
let session;
let reversed = false;

async function call(method, path, body) {
  const response = await fetch(endpoint + path, { method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(180_000) });
  const { value } = await response.json();
  if (!response.ok) throw new Error(`${method} ${path}: ${value.message}`);
  return value;
}

const command = (method, path, body) => call(method, `/session/${session}${path}`, body);
const evaluate = (script, ...args) => command('POST', '/execute/sync', { script, args });
const evaluateAsync = (script, ...args) => command('POST', '/execute/async', { script, args });
const open = (url) => command('POST', '/url', { url });

async function waitFor(check, description, limit = 60_000) {
  const end = Date.now() + limit;
  do {
    const value = await check();
    if (value) return value;
    await delay(250);
  } while (Date.now() < end);
  throw new Error(`Timed out waiting for ${description}`);
}

function round(value) { return Math.round(value * 10) / 10; }
const origin = `http://127.0.0.1:${fixturePort}`;
async function openOptions() {
  await command('POST', '/moz/context', { context: 'chrome' });
  try {
    await evaluate(`
      const policy = WebExtensionPolicy.getByID(arguments[0]);
      const browserWindow = Services.wm.getMostRecentWindow('navigator:browser');
      const browserElement = browserWindow?.gBrowser?.selectedBrowser ?? window.browsingContext?.embedderElement
        ?? Services.wm.getMostRecentWindow(null)?.document.querySelector('browser');
      if (!policy || !browserElement) throw new Error('Extension options could not be opened in this Gecko session');
      browserElement.loadURI(Services.io.newURI(policy.getURL('options.html')), {
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
      });
    `, geckoId);
  } finally { await command('POST', '/moz/context', { context: 'content' }); }
}
const detectionState = (id) => evaluate(`return document.getElementById(arguments[0])?.getAttribute('data-pureview-image');`, id);
const approved = (id) => waitFor(async () => {
  const state = await detectionState(id);
  return state === 'masked' || state === 'clear' ? state : undefined;
}, `${id} approval`);
const memory = async () => !serial ? undefined : (await adb('shell', 'dumpsys', 'meminfo', androidPackage))
  .split('\n').map((line) => /TOTAL PSS:\s*(\d+)/.exec(line)?.[1]).filter(Boolean).map(Number).reduce((sum, kb) => sum + kb, 0);

const masks = () => evaluate(`
  const image = document.querySelector('#photo');
  const match = /#([^"#]+)"\\)/.exec(getComputedStyle(image).filter);
  return Array.from(document.getElementById(match?.[1])?.querySelectorAll('feFlood') ?? [], node => ({
    color: getComputedStyle(node).floodColor, opacity: getComputedStyle(node).floodOpacity,
    box: ['x','y','width','height'].map(key => Number(node.getAttribute(key))),
  }));
`);

function coverage([x, y, width, height], geometry) {
  let covered = 0;
  for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) {
    const a = x + (i + .5) * width / 32;
    const b = y + (j + .5) * height / 32;
    if (geometry.some(({ box: [left, top, w, h] }) => a >= left && a < left + w && b >= top && b < top + h)) covered++;
  }
  return round(covered * 100 / 1024);
}

try {
  await waitFor(async () => {
    if (driverError) throw driverError;
    if (driver.exitCode !== null) throw new Error(`GeckoDriver exited with code ${driver.exitCode}`);
    return call('GET', '/status').then(({ ready }) => ready, () => false);
  }, 'GeckoDriver', 20_000);
  if (serial) {
    await adb('reverse', `tcp:${fixturePort}`, `tcp:${fixturePort}`);
    reversed = true;
  }
  const config = {
    ...(serial ? { androidPackage, androidDeviceSerial: serial } : { ...(binary ? { binary: resolve(binary) } : {}) }),
    args: serial ? [] : ['-headless'],
    prefs: { 'extensions.webextensions.uuids': JSON.stringify({ [geckoId]: uuid }), 'browser.shell.checkDefaultBrowser': false,
      'browser.aboutwelcome.enabled': false, 'browser.startup.homepage_override.mstone': 'ignore' },
  };
  const start = await call('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'firefox',
    pageLoadStrategy: 'eager', 'moz:firefoxOptions': config } } });
  session = start.sessionId;
  await command('POST', '/timeouts', { script: 90_000, pageLoad: 90_000 });
  if (serial) {
    const remote = `/sdcard/Android/data/${androidPackage}/files/pureview-test.xpi`;
    await adb('shell', 'mkdir', '-p', remote.slice(0, remote.lastIndexOf('/')));
    await adb('push', addon, remote);
    await command('POST', '/moz/addon/install', { path: remote, temporary: true });
  } else await command('POST', '/moz/addon/install', { path: addon, temporary: true });
  const initialPss = await memory();

  await openOptions();
  await waitFor(() => evaluate('return !!document.querySelector("#category-hair")'), 'advanced settings');
  await evaluate('document.querySelector(\'input[value="strict"]\').click()');
  await waitFor(() => evaluateAsync(`
    const done = arguments[0]; browser.storage.local.get('modesty-profile').then(v => done(v['modesty-profile']?.preset === 'strict'));
  `), 'saved Strict preset');
  await open(origin);
  assert.equal(await evaluate('const img=document.querySelector("#photo");return img&&!["masked","clear"].includes(img.getAttribute("data-pureview-image"))?getComputedStyle(img).opacity:"early-approval";'), '0');
  if (modelFault) {
    await waitFor(async () => {
      const paint = await detectionState('photo');
      assert(!['masked', 'clear'].includes(paint), 'A failed model load must not approve the image');
      return paint === 'blocked';
    }, 'concealment after the model load failures');
    assert.equal(await evaluate('return getComputedStyle(document.querySelector("#photo")).opacity'), '0');
    await evaluate('window.dispatchEvent(new Event("online"));');
  }
  assert.equal(await approved('photo'), 'masked');
  const cold = await evaluate('return { reveal:window.approvals[0], imageLoad:window.imageLoadedAt }');
  assert(cold.reveal >= cold.imageLoad);
  const actualFilter = await masks();
  assert(actualFilter.length && actualFilter.every(({ color, opacity }) => color === 'rgb(0, 0, 0)' && opacity === '1'));
  const pixelBox = actualFilter.map(({ box }) => box).sort((a, b) => b[2] * b[3] - a[2] * a[3])[0];
  const element = await command('POST', '/element', { using: 'css selector', value: '#photo' });
  const screenshot = await command('GET', `/element/${Object.values(element)[0]}/screenshot`);
  const pixel = await evaluateAsync(`
    const [base64, [x,y,w,h], done] = arguments;
    createImageBitmap(new Blob([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], {type:'image/png'})).then(bitmap => {
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d'); ctx.drawImage(bitmap, 0, 0);
      done(Array.from(ctx.getImageData(Math.floor((x+w/2)*canvas.width), Math.floor((y+h/2)*canvas.height),1,1).data));
    }, () => done(null));
  `, screenshot, pixelBox);
  assert.deepEqual(pixel, [0, 0, 0, 255], 'Masked pixel should be fully opaque black in the browser');
  await open(origin + '/?repeat=1');
  assert.equal(await approved('photo'), 'masked');
  const warm = await evaluate('return { reveal:window.approvals[0], imageLoad:window.imageLoadedAt }');
  await evaluate(`
    const image = new Image(300,220); image.id='added'; image.src='/photo.jpg?file=market.jpg';
    document.querySelector('#dynamic').append(image); image.scrollIntoView();
  `);
  assert.equal(await approved('added'), 'clear');
  const accuracy = [];
  if (process.env.PV_GECKO_QUICK !== '1') for (const { file, samples } of photos) {
    await open(`${origin}/?fast=1&file=${encodeURIComponent(file)}`);
    const state = await approved('photo');
    const geometry = await masks();
    const targets = (samples.target ?? []).map((box) => coverage(box, geometry));
    if (file === 'market.jpg') assert.equal(state, 'clear');
    else if (file !== 'reclining-swimwear.jpg') assert(targets.every((value) => value >= 95), `${file} coverage: ${targets}`);
    accuracy.push({ file, targets, masks: geometry.length });
  }
  const activePss = await memory();
  await openOptions();
  await waitFor(() => evaluate('return !!document.querySelector("#category-hair")'), 'advanced settings');
  const status = await evaluateAsync(`
    const done = arguments[0]; browser.runtime.sendMessage({type:'model-status'}).then(done, error=>done({error:String(error)}));
  `);
  assert.deepEqual(status, { state: 'ready', backend: 'wasm' });
  await evaluate(`
    const language = document.getElementById('language'); language.value='he'; language.dispatchEvent(new Event('change'));
  `);
  await waitFor(() => evaluate('return document.documentElement.lang==="he" && document.documentElement.dir==="rtl"'), 'Hebrew RTL');
  if (!serial) await command('POST', '/window/rect', { width: 320, height: 720 });
  assert(await evaluate('return document.documentElement.scrollWidth<=innerWidth'));
  for (const language of ['ar', 'en', 'he']) {
    await evaluate(`const language=document.getElementById('language');language.value=arguments[0];language.dispatchEvent(new Event('change'));`, language);
    await waitFor(() => evaluate('return document.documentElement.lang===arguments[0] && document.documentElement.dir===arguments[1]', language, language === 'en' ? 'ltr' : 'rtl'), `${language} locale`);
    assert(await evaluate('return document.documentElement.scrollWidth<=innerWidth'));
  }
  const afterUi = await evaluate('return { width:innerWidth, scrollWidth:document.documentElement.scrollWidth, dir:document.documentElement.dir }');
  let persistedCache;
  if (!serial && process.env.PV_GECKO_QUICK !== '1') {
    await open(origin + '/?fast=1');
    assert.equal(await approved('photo'), 'masked');
    await command('POST', '/moz/context', { context: 'chrome' });
    try {
      const error = await evaluateAsync(`
        const [id, done] = arguments;
        const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
        AddonManager.getAddonByID(id).then(async addon => { await addon.disable(); await addon.enable(); })
          .then(() => done(null), error => done(String(error)));
      `, geckoId);
      assert.equal(error, null);
    } finally { await command('POST', '/moz/context', { context: 'content' }); }
    await open(origin + '/?fast=1&after-worker-restart=1');
    assert.equal(await approved('photo'), 'masked');
    await openOptions();
    await waitFor(() => evaluate('return document.documentElement.lang==="he"'), 'persisted locale');
    const afterRestart = await evaluateAsync(`
      const done = arguments[0]; browser.runtime.sendMessage({type:'model-status'}).then(done);
    `);
    assert.deepEqual(afterRestart, { state: 'idle' }, 'Worker restart should reuse verified detections without loading a model');
    persistedCache = true;
  }
  // A page can load the image while the separate requests used for local analysis are failing.
  await evaluate('document.querySelector(\'input[value="basic"]\').click()');
  await waitFor(() => evaluateAsync(`
    const done = arguments[0]; browser.storage.local.get('modesty-profile').then(v => done(v['modesty-profile']?.preset === 'basic'));
  `), 'saved Basic preset');
  await open(`${origin}/?fast=1&interrupted=1`);
  await waitFor(() => evaluate('return document.querySelector("#photo")?.naturalWidth > 0'), 'browser image load');
  await waitFor(async () => {
    const paint = await detectionState('photo');
    assert.notEqual(paint, 'clear', 'A temporary acquisition error must not reveal the image');
    return paint === 'blocked';
  }, 'approval to remain closed after both failed attempts');
  assert.equal(await evaluate('return getComputedStyle(document.querySelector("#photo")).opacity'), '0');
  networkRecovered = true;
  await evaluate('window.dispatchEvent(new Event("online"));');
  await approved('photo');
  console.log(JSON.stringify({ target: serial ? 'android' : 'desktop-firefox', browser: start.capabilities.browserVersion,
    backend: status.backend, coldRevealMs: round(cold.reveal), warmRevealMs: round(warm.reveal),
    coldAfterImageLoadMs: round(cold.reveal - cold.imageLoad), warmAfterImageLoadMs: round(warm.reveal - warm.imageLoad),
    opaqueMasks: actualFilter.length, initialPssKiB: initialPss, activePssKiB: activePss, rtl: afterUi, persistedCache, recoveredNetwork: true,
    ...(modelFault ? { recoveredModel: true } : {}), accuracy }));
} catch (error) {
  if (driverLog) console.error(driverLog);
  throw error;
} finally {
  if (session) await command('DELETE', '').catch(() => undefined);
  if (reversed) await adb('reverse', '--remove', `tcp:${fixturePort}`).catch(() => undefined);
  driver.kill();
  fixture.close();
}
