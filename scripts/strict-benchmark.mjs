import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { access, mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromeDist } from './artifacts.mjs';

const fixtureDir = resolve(process.env.PV_STRICT_FIXTURES ?? 'test/assets/strict');
const photos = JSON.parse(await readFile(resolve(fixtureDir, 'samples.json'), 'utf8'));
const files = new Map(await Promise.all(photos.map(async ({ file }) => [file, await readFile(resolve(fixtureDir, file))])));
if (process.env.PV_STRICT_REPORTED) {
  const [reported] = JSON.parse(await readFile('test/reported-samples.json', 'utf8'));
  photos.push(reported);
  files.set(reported.file, await readFile(process.env.PV_STRICT_REPORTED));
}
files.set('warmup.jpg', await readFile('test/assets/runner.jpg'));
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  const file = url.searchParams.get('file');
  if (!files.has(file)) return response.writeHead(404).end();
  if (url.pathname === '/image' && /^[0-2]$/.test(url.searchParams.get('run') ?? '')) {
    // JPEG decoders ignore the byte after EOI. Vary it to measure fresh inference on the same pixels.
    response.writeHead(200, { 'Content-Type': 'image/jpeg' });
    return response.end(Buffer.concat([files.get(file), Buffer.from([Number(url.searchParams.get('run'))])]));
  }
  if (url.pathname !== '/photo') return response.writeHead(404).end();
  response.writeHead(200, { 'Content-Type': 'text/html' });
  response.end(`<!doctype html><title>PureView accuracy fixture</title>
    <style>body{margin:0;background:white}img{display:block;max-width:660px;max-height:670px}</style>
    <img alt="Benchmark photograph" src="/image?file=${encodeURIComponent(file)}&amp;run=0">`);
});

process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve('.cache/browsers');
const { chromium } = await import('playwright-core');
const baseline = process.env.PV_BASELINE ?? '.cache/baseline-0.5.0/chrome-desktop';
const hardware = process.env.PV_STRICT_BACKEND === 'webgpu-hardware';
const artifacts = await access(resolve(baseline, 'manifest.json')).then(() => [baseline, chromeDist], () => [chromeDist]);
await new Promise((done, reject) => { server.on('error', reject); server.listen(0, '127.0.0.1', done); });
const origin = `http://127.0.0.1:${server.address().port}`;

function measured(regions, state, samples) {
  const total = 128;
  const covered = (x, y) => state === 'blocked' || regions.some(([left, top, width, height]) =>
    x >= left && x < left + width && y >= top && y < top + height);
  const fraction = (area) => {
    const grid = 48;
    let masked = 0;
    for (let j = 0; j < grid; j++) for (let i = 0; i < grid; i++) {
      masked += Number(covered(area[0] + (i + .5) * area[2] / grid, area[1] + (j + .5) * area[3] / grid));
    }
    return +(100 * masked / grid ** 2).toFixed(1);
  };
  let masked = 0;
  for (let y = 0; y < total; y++) for (let x = 0; x < total; x++) masked += Number(covered((x + .5) / total, (y + .5) / total));
  const wanted = samples?.target?.map(fraction) ?? [];
  const unwanted = samples?.clear?.map(fraction) ?? [];
  const mean = (values) => values.length ? +(values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1) : null;
  return { coverage: mean(wanted), missedRegions: wanted.filter((value) => value < 50).length, targets: wanted.length,
    unnecessary: mean(unwanted), masked: +(100 * masked / total ** 2).toFixed(1), byTarget: wanted };
}

async function run(artifact) {
  const extension = resolve(artifact);
  const version = JSON.parse(await readFile(resolve(extension, 'manifest.json'), 'utf8')).version;
  await mkdir('.cache/browser-profiles', { recursive: true });
  const profile = await mkdtemp('.cache/browser-profiles/strict-');
  const context = await chromium.launchPersistentContext(resolve(profile), {
    channel: 'chromium', headless: true, viewport: { width: 720, height: 720 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
      ...(hardware ? ['--enable-unsafe-webgpu', '--enable-gpu'] : ['--disable-gpu', '--disable-webgpu'])],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 15_000 });
    const page = context.pages()[0];
    const level = version === '0.2.0' ? 2 : 3;
    // Initiate sessions before measuring. Both builds use their shipped Strict profile.
    await worker.evaluate(() => chrome.storage.local.set({ 'modesty-profile': { preset: 'strict' } }));
    await page.goto(`${origin}/photo?file=warmup.jpg`);
    await page.waitForSelector('img:is([data-pureview-image="clear"],[data-pureview-image="blocked"],[data-pureview-image="masked"])');
    const status = await worker.evaluate(() => chrome.runtime.sendMessage({ target: 'inference', type: 'status' }));
    assert.deepEqual(status, { state: 'ready', backend: hardware ? 'webgpu' : 'wasm' });
    const rows = [];
    for (const { file, samples } of photos) {
      const pipeline = await worker.evaluate(async ({ origin, file, level }) => {
        const times = [];
        for (let i = 0; i < 3; i++) {
          const start = performance.now();
          const result = await chrome.runtime.sendMessage({ target: 'inference', type: 'analyze', id: `accuracy/${file}/${i}`,
            priority: 0, parts: level, source: { url: `${origin}/image?file=${encodeURIComponent(file)}&run=${i}` } });
          if (result.outcome !== 'ok') throw new Error(`Cannot analyze ${file}: ${result.outcome}`);
          times.push(Math.round(performance.now() - start));
        }
        return times.sort((a, b) => a - b);
      }, { origin, file, level });
      await page.goto(`${origin}/photo?file=${encodeURIComponent(file)}`);
      await page.waitForSelector('img:is([data-pureview-image="clear"],[data-pureview-image="blocked"],[data-pureview-image="masked"])');
      const { regions, state } = await page.locator('img').evaluate((image) => {
        const filter = getComputedStyle(image).filter;
        const id = /#([^"#]+)"\)/.exec(filter)?.[1];
        const regions = Array.from(document.getElementById(id)?.querySelectorAll('feFlood') ?? [], (node) =>
          ['x', 'y', 'width', 'height'].map((key) => Number(node.getAttribute(key))));
        return { regions, state: image.getAttribute('data-pureview-image') };
      });
      if (state === 'masked') assert(regions.length, `No mask geometry for ${file}`);
      rows.push({ file, ...measured(regions, state, samples), pipelineMs: pipeline[1], maskPieces: regions.length, state });
    }
    console.log(JSON.stringify({ version, photos: rows }, null, 2));
    if (version !== '0.2.0' && !process.env.PV_STRICT_FIXTURES) {
      for (const file of ['beach.jpg', 'cropped-beach.jpg', 'crossed-legs.jpg', 'fashion.jpg', 'park-bench.jpg', 'volleyball.jpg', 'yoga-pair.jpg']) {
        const result = rows.find((row) => row.file === file);
        assert.equal(result.missedRegions, 0, `Missed marked area in ${file}`);
      }
      assert(rows.find((row) => row.file === 'cropped-beach.jpg').masked < 70, 'The cropped photo should keep visible background');
      assert(rows.find((row) => row.file === 'volleyball.jpg').masked < 75, 'The two-player photo should keep visible background');
      assert.equal(rows.find((row) => row.file === 'market.jpg').masked, 0, 'The negative photograph should stay visible');
    }
    if (process.env.PV_STRICT_REPORTED && version !== '0.2.0') {
      assert.deepEqual(rows.find(({ file }) => file === 'reported.jpg')?.byTarget, Array(7).fill(100));
    }
    return { version, rows };
  } finally { await context.close(); }
}

try {
  const runs = [];
  for (const artifact of artifacts) runs.push(await run(artifact));
  if (runs.length === 2 && ['0.3.0', '0.4.0', '0.5.0'].includes(runs[0].version)) {
    for (const original of runs[0].rows) {
      const current = runs[1].rows.find(({ file }) => file === original.file);
      assert.deepEqual({ targetCoverage: current.byTarget, masked: current.masked, clearArea: current.unnecessary, masks: current.maskPieces },
        { targetCoverage: original.byTarget, masked: original.masked, clearArea: original.unnecessary, masks: original.maskPieces }, original.file);
    }
  }
}
finally { server.close(); }
