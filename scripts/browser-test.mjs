import assert from 'node:assert/strict';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fixture } from './fixture.mjs';
import { profilingBuild } from './profile-build.mjs';
import { chromeDist } from './artifacts.mjs';

process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve('.cache/browsers');
const { chromium } = await import('playwright-core');
const useGpu = process.env.PV_WEBGPU === '1';
const softwareAdapter = useGpu || process.env.PV_WEBGPU === 'fallback';
const extension = resolve(useGpu ? '.cache/browser-webgpu' : chromeDist);
if (useGpu) await profilingBuild({ out: extension, forceGpu: true });
const profile = await mkdir('.cache/browser-profiles', { recursive: true }).then(() => mkdtemp('.cache/browser-profiles/pureview-'));
const { server, url, changeImage } = await fixture();
let context;

async function pixel(element, x, y) {
  const screenshot = await element.screenshot();
  return element.page().evaluate(async ({ data, x, y }) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))]));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return Array.from(ctx.getImageData(x, y, 1, 1).data);
  }, { data: screenshot.toString('base64'), x, y });
}

try {
  context = await chromium.launchPersistentContext(resolve(profile), {
    channel: 'chromium', headless: true, viewport: { width: 1120, height: 820 },
    args: [
      `--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
      ...(softwareAdapter ? ['--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--disable-gpu', '--disable-webgpu']),
    ],
  });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 15_000 });
  const id = new URL(worker.url()).hostname;
  const ext = `chrome-extension://${id}`;
  const page = context.pages()[0];
  const state = async (id, value) => {
    await page.bringToFront();
    try { await page.waitForSelector(`#${id}[data-pureview-image="${value}"]`, { timeout: 20_000 }); }
    catch (error) {
      throw new Error(`${id} expected ${value}, got ${await page.locator(`#${id}`).getAttribute('data-pureview-image')}`, { cause: error });
    }
  };
  await worker.evaluate(() => chrome.storage.local.set({ 'modesty-profile': { preset: 'basic' } }));
  const started = performance.now();
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  assert.equal(await page.locator('#slow').evaluate((node) => getComputedStyle(node).opacity), '0');
  await state('static', 'clear');
  const firstMs = Math.round(performance.now() - started);
  await state('duplicate', 'clear');
  await state('slow', 'clear');
  await state('responsive', 'clear');
  await page.waitForSelector('#background[data-pureview-bg="clear"]');

  const modelStatus = await worker.evaluate(() => chrome.runtime.sendMessage({ target: 'inference', type: 'status' }));
  assert.deepEqual(modelStatus, { state: 'ready', backend: useGpu ? 'webgpu' : 'wasm' });
  const positive = await worker.evaluate((origin) => chrome.runtime.sendMessage({
    target: 'inference', type: 'analyze', id: 'test/positive', priority: 0, source: { url: `${origin}/astronaut.png` },
  }), url);
  assert.equal(positive.outcome, 'ok');
  assert(positive.analysis.detections.some(({ label, score, width, height }) => label === 'FACE_FEMALE' && score > .5 && width > 0 && height > 0));

  const analyzeMutable = (id) => worker.evaluate(({ origin, id }) => chrome.runtime.sendMessage({
    target: 'inference', type: 'analyze', id, priority: 0, source: { url: `${origin}/mutable.png` },
  }), { origin: url, id });
  const beforeChange = await analyzeMutable('test/mutable-before');
  changeImage();
  const afterChange = await analyzeMutable('test/mutable-after');
  assert.deepEqual([beforeChange.outcome, afterChange.outcome], ['ok', 'ok']);
  assert.equal(beforeChange.analysis.width, afterChange.analysis.width);
  assert.equal(beforeChange.analysis.height, afterChange.analysis.height);
  assert(!beforeChange.analysis.detections.some(({ label }) => label === 'FACE_FEMALE'));
  assert(afterChange.analysis.detections.some(({ label }) => label === 'FACE_FEMALE'));

  const partsProfile = await worker.evaluate(async ({ origin }) => {
    const times = [];
    const outputs = [];
    let job = 0;
    for (const parts of [0, 1, 2, 3, 3]) {
      const start = performance.now();
      outputs.push(await chrome.runtime.sendMessage({ target: 'inference', type: 'analyze', id: `test/runner-${++job}`, priority: 0,
        parts, source: { url: `${origin}/runner.jpg` } }));
      times.push(Math.round(performance.now() - start));
    }
    return { times, outputs };
  }, { origin: url });
  for (const result of partsProfile.outputs) assert.equal(result.outcome, 'ok');
  assert.equal(partsProfile.outputs[0].analysis.parts, undefined);
  assert.equal(partsProfile.outputs[1].analysis.parts.level, 1);
  assert.equal(partsProfile.outputs[2].analysis.parts.level, 2);
  assert(!partsProfile.outputs[2].analysis.parts.transient);
  const runnerRegions = partsProfile.outputs[2].analysis.parts.regions;
  const found = [...new Set(runnerRegions.filter(({ score }) => score > .4).map(({ category }) => category))];
  assert(found.includes('hair'), `Hair categories returned: ${found}`);
  assert(found.includes('arms') && found.includes('shoulders'), `Upper body categories returned: ${found}`);
  assert(['thighs', 'knees', 'lowerLegs'].every((category) => found.includes(category)), `Lower body categories returned: ${found}`);
  assert(partsProfile.outputs[3].analysis.parts.coverage.length > 0);
  assert.deepEqual(partsProfile.outputs[2].analysis.parts.regions, partsProfile.outputs[3].analysis.parts.regions);
  assert.deepEqual(partsProfile.outputs[3].analysis.parts, partsProfile.outputs[4].analysis.parts);
  const greens = await worker.evaluate((origin) => chrome.runtime.sendMessage({ target: 'inference', type: 'analyze', id: 'test/green', priority: 0,
    parts: 2, source: { url: `${origin}/green.png` } }), url);
  assert(!greens.analysis.parts.uncertainFrom);
  assert(!greens.analysis.parts.regions.some(({ category, score }) => category === 'hair' && score >= .30));

  const settings = await context.newPage();
  await settings.goto(`${ext}/options.html`);
  await settings.waitForSelector('input[name="preset"][value="basic"]:checked');
  for (const unavailable of ['neck', 'cleavage', 'swimwear', 'underwear', 'tightClothing', 'sexualContent']) {
    assert.equal(await settings.locator(`#category-${unavailable}`).count(), 0);
    assert.equal(await settings.locator(`#status-${unavailable}`).textContent(), 'Unavailable');
  }
  await settings.locator('input[name="preset"][value="strict"]').check();
  await settings.waitForSelector('#strict-coverage:checked');
  assert(!await settings.locator('#full-on-uncertain').isChecked());
  await state('broken', 'blocked');
  await state('vector', 'blocked');
  await page.waitForSelector('#complex[data-pureview-bg="blocked"]');
  assert.equal(await page.locator('#vector').evaluate((node) => getComputedStyle(node).opacity), '0');

  await page.locator('#replace').click();
  await page.waitForFunction(() => document.querySelector('#static').currentSrc.endsWith('/green.png'));
  await state('static', 'clear');
  await page.locator('#append').click();
  await state('appended', 'clear');
  await page.setViewportSize({ width: 580, height: 820 });
  await page.waitForFunction(() => document.querySelector('#responsive').currentSrc.endsWith('/green.png'));
  await state('responsive', 'clear');
  await page.locator('#lazy').scrollIntoViewIfNeeded();
  await state('lazy', 'clear');

  await settings.locator('input[name="preset"][value="basic"]').check();
  await state('vector', 'clear');
  await settings.locator('#padding').press('End');
  await settings.waitForSelector('input[name="preset"][value="custom"]:checked');
  assert.equal(await settings.locator('#padding').inputValue(), '40');
  for (const category of ['chest', 'buttocks', 'nudity']) await settings.locator(`#category-${category}`).uncheck();
  await page.evaluate(() => {
    const image = new Image(210, 266);
    image.id = 'runner';
    image.alt = 'A runner during the Army Ten-Miler';
    image.src = '/runner.jpg';
    document.querySelector('#added').prepend(image);
  });
  await page.locator('#runner').scrollIntoViewIfNeeded();
  await state('runner', 'clear');
  await settings.locator('#audience').selectOption('men');
  await settings.waitForSelector('input[name="preset"][value="custom"]:checked');
  await settings.locator('#category-hair').check();
  await state('runner', 'masked');
  const hair = runnerRegions.find(({ category, score }) => category === 'hair' && score > .55);
  assert(hair);
  const dims = await page.locator('#runner').boundingBox();
  assert.deepEqual(await pixel(page.locator('#runner'), Math.floor((hair.x + hair.width / 2) * dims.width), Math.floor((hair.y + hair.height / 2) * dims.height)), [0, 0, 0, 255]);
  await settings.locator('#full-image').check();
  await page.waitForFunction(() => {
    const match = /#([^"#]+)"\)/.exec(getComputedStyle(document.querySelector('#runner')).filter);
    const mask = match && document.getElementById(match[1])?.querySelector('feFlood');
    return mask?.getAttribute('width') === '1' && mask?.getAttribute('height') === '1';
  });
  assert.deepEqual(await pixel(page.locator('#runner'), 5, 5), [0, 0, 0, 255]);
  await settings.locator('#category-hair').uncheck();
  await state('runner', 'clear');
  await settings.locator('#reset-modesty').click();
  await settings.waitForSelector('input[name="preset"][value="religious"]:checked');
  await state('runner', 'masked');

  await worker.evaluate((origin) => chrome.storage.local.set({ [`disabled-site:${origin}`]: true }), url);
  await page.waitForSelector('html[data-pureview-off]');
  assert.equal(await page.locator('#vector').evaluate((node) => getComputedStyle(node).opacity), '1');

  await settings.locator('#language').selectOption('he');
  await settings.waitForSelector('html[lang="he"][dir="rtl"]');
  await settings.setViewportSize({ width: 320, height: 720 });
  assert(await settings.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert((await settings.locator('#category-hair').locator('..').boundingBox()).height >= 44);
  assert((await settings.locator('#reset-modesty').boundingBox()).height >= 44);
  await settings.locator('#theme').selectOption('dark');
  await settings.waitForSelector('html[data-theme="dark"]');
  await settings.locator('#full-image').check();
  await settings.waitForSelector('input[name="preset"][value="custom"]:checked');
  await settings.reload();
  await settings.waitForSelector('#full-image:checked');
  const popup = await context.newPage();
  await popup.goto(`${ext}/popup.html`);
  await popup.waitForSelector('html[lang="he"][dir="rtl"][data-theme="dark"]');
  assert(await popup.locator('#open-settings').isVisible());
  await popup.locator('#enabled').uncheck();
  await popup.waitForFunction(() => document.querySelector('#status-title').textContent === 'ההגנה כבויה');
  await popup.locator('input[name="preset"][value="basic"]').check();
  await popup.waitForFunction(async () => (await chrome.storage.local.get('modesty-profile'))['modesty-profile']?.preset === 'basic');
  await popup.reload();
  await popup.waitForSelector('input[name="preset"][value="basic"]:checked');

  const mock = await context.newPage();
  await mock.goto(`${url}/mock`);
  await mock.waitForSelector('html[data-mock-ready]');
  for (const [selector, x, y] of [['#mock-cover', 80, 42], ['#mock-contain', 90, 48], ['#mock-full', 10, 10], ['#mock-background', 80, 42], ['#mock-seam', 98, 42]]) {
    assert.deepEqual(await pixel(mock.locator(selector), x, y), [0, 0, 0, 255], selector);
  }
  assert.notDeepEqual(await pixel(mock.locator('#mock-cover'), 15, 15), [0, 0, 0, 255]);
  assert.notDeepEqual(await pixel(mock.locator('#mock-seam'), 15, 42), [0, 0, 0, 255]);
  await mock.locator('#mock-cover').evaluate((node) => { node.style.width = '260px'; });
  await mock.setViewportSize({ width: 1000, height: 700 });
  assert.deepEqual(await pixel(mock.locator('#mock-cover'), 100, 40), [0, 0, 0, 255]);
  console.log(JSON.stringify({ browser: context.browser()?.version() ?? 'Chrome for Testing 159.0.8154.6', backend: modelStatus.backend, firstImageMs: firstMs,
    positive: positive.analysis.detections.find(({ label }) => label === 'FACE_FEMALE'), partsProfileMs: partsProfile.times, runnerCategories: found }));
} finally {
  await context?.close();
  server.close();
}
