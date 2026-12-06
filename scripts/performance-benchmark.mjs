import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { profilingBuild } from './profile-build.mjs';

const paths = ['test/assets/runner.jpg', 'test/assets/strict/beach.jpg', 'test/assets/strict/yoga-pair.jpg',
  'test/assets/strict/park-bench.jpg', 'test/assets/strict/volleyball.jpg', 'test/assets/strict/fashion.jpg'];
const images = await Promise.all(paths.map((path) => readFile(path)));
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  body{margin:12px;font:16px system-ui}button{position:fixed;top:10px;right:12px;z-index:2;width:98px;height:36px}
  main{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:64px}img{width:100%;height:190px;object-fit:cover;background:#ddd}
</style></head><body><button id="interaction">Click</button><main></main><script>
  const info={lags:[],long:[],reveals:[],clicks:[]}; window.metrics=info;
  let previous=performance.now(); setInterval(()=>{const now=performance.now();info.lags.push(Math.max(0,now-previous-25));previous=now},25);
  new PerformanceObserver(list=>info.long.push(...list.getEntries().map(entry=>entry.duration))).observe({type:'longtask',buffered:true});
  document.querySelector('button').addEventListener('click',()=>{const start=performance.now();requestAnimationFrame(()=>info.clicks.push(performance.now()-start));});
  const params=new URLSearchParams(location.search); const group=params.get('group'); const main=document.querySelector('main');
  const loaded=new WeakMap(); const done=new WeakSet();
  function sample(image){
    if(done.has(image)||!image.complete||!image.naturalWidth)return;
    if(!document.documentElement.hasAttribute('data-pureview-off')&&!['clear','masked'].includes(image.getAttribute('data-pureview-image')))return;
    const box=image.getBoundingClientRect();
    if(box.bottom<=0||box.top>=innerHeight||document.hidden)return;
    done.add(image); const time=performance.now(); info.reveals.push({i:Number(image.dataset.fixture),page:time,wait:time-(loaded.get(image)??time)});
  }
  document.addEventListener('load',e=>{if(e.target instanceof HTMLImageElement){loaded.set(e.target,performance.now());sample(e.target)}},true);
  new MutationObserver(records=>{for(const item of records){if(item.target instanceof HTMLImageElement)sample(item.target);
    else if(item.attributeName==='data-pureview-off')document.querySelectorAll('img').forEach(sample)}})
    .observe(document.documentElement,{subtree:true,attributes:true,attributeFilter:['data-pureview-image','data-pureview-off']});
  const observer=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting)sample(entry.target)});
  window.addImages=(count,offset=0)=>{for(let i=offset;i<offset+count;i++){
    const image=new Image();image.alt='Benchmark photo';image.loading=i<12?'eager':'lazy';image.dataset.fixture=i;
    image.src='/asset?group='+encodeURIComponent(group)+'&i='+i;main.append(image);observer.observe(image);
  }};
  addImages(Number(params.get('count')));
</script></body></html>`;

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/favicon.ico') return res.writeHead(204).end();
  if (url.pathname === '/asset') {
    const i = Number(url.searchParams.get('i'));
    if (!Number.isInteger(i) || i < 0 || i > 400) return res.writeHead(404).end();
    const group = url.searchParams.get('group') ?? '';
    const variant = i % images.length;
    // Trailing JPEG bytes distinguish cold cases while retaining exact decoded pixels; every sixth URL repeats bytes.
    const image = Buffer.concat([images[variant], Buffer.from(group)]);
    return res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'max-age=3600' }).end(image);
  }
  return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html);
});

const fast = process.env.PV_PERF_QUICK === '1';
const compare = process.env.PV_PERF_COMPARE === '1';
const baselineOnly = process.env.PV_PERF_BASELINE_ONLY === '1';
const currentOnly = process.env.PV_PERF_CURRENT_ONLY === '1';
const gpu = process.env.PV_PERF_BACKEND === 'webgpu';
const hardware = process.env.PV_PERF_BACKEND === 'webgpu-hardware';
const backend = gpu ? 'webgpu-software' : hardware ? 'webgpu-hardware' : 'wasm';
const graphicsFlags = gpu ? ['--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  : hardware ? ['--enable-unsafe-webgpu', '--enable-gpu'] : ['--disable-gpu', '--disable-webgpu'];
process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve('.cache/browsers');
const { chromium } = await import('playwright-core');
await mkdir('.cache/browser-profiles', { recursive: true });
await new Promise((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done); });
const site = `http://127.0.0.1:${server.address().port}`;

function distribution(values) {
  const known = values.filter(Number.isFinite).sort((a, b) => a - b);
  const at = (p) => +(known[Math.ceil(known.length * p) - 1]?.toFixed(1) ?? 0);
  return { n: known.length, median: at(.5), p95: at(.95) };
}

async function waitImages(page, count) {
  await page.waitForFunction((n) => window.metrics?.reveals.length >= n, count, { timeout: 120_000 });
}

const preset = (name) => name === 'custom' ? { preset: 'custom', custom: {
  categories: ['hair', 'arms', 'shoulders'], audience: 'women', sensitivity: 50, padding: 16, concealFailures: true,
  fullImage: false, strictCoverage: false, fullOnUncertain: false,
} } : { preset: name };

async function run(name, artifact) {
  const profile = resolve(await mkdtemp('.cache/browser-profiles/perf-'));
  let context;
  let worker;
  let page;
  let cdp;
  let browserCDP;
  async function launch() {
    context = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true,
      viewport: { width: 1024, height: 702 }, args: ['--enable-precise-memory-info',
        `--disable-extensions-except=${artifact}`, `--load-extension=${artifact}`,
        ...graphicsFlags] });
    worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 15000 });
    page = context.pages()[0];
    cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    browserCDP = await context.browser()?.newBrowserCDPSession().catch(() => undefined);
  }
  const readOffscreen = () => worker.evaluate(() => chrome.runtime.sendMessage({ target: 'inference', type: 'performance-test' }).catch(() => null));
  const processInfo = () => browserCDP?.send('SystemInfo.getProcessInfo').catch(() => undefined);
  async function workload(label, count, profileName, group, { scroll = false, tabs = false, off = false, reload = false } = {}) {
    await worker.evaluate(({ profile, enabled }) => chrome.storage.local.set({ 'modesty-profile': profile, 'setting:enabled': enabled }),
      { profile: preset(profileName), enabled: !off });
    const target = `${site}/?count=${count}&group=${encodeURIComponent(group)}`;
    const samplingStarted = Date.now();
    const start = await cdp.send('Performance.getMetrics');
    const processes = await processInfo();
    const background = [];
    if (tabs) {
      for (let i = 0; i < 2; i++) {
        const other = await context.newPage();
        background.push(other);
        await other.goto(`${site}/?count=50&group=${group}-background-${i}`, { waitUntil: 'domcontentloaded' });
      }
      await page.bringToFront();
    }
    if (reload) await page.reload({ waitUntil: 'domcontentloaded' });
    else await page.goto(target, { waitUntil: 'domcontentloaded' });
    await page.locator('#interaction').click();
    await waitImages(page, Math.min(count, 12));
    if (scroll) {
      await page.evaluate(() => { window.addImages(20, 10); document.querySelector('[data-fixture="12"]').scrollIntoView(); });
      await waitImages(page, 18);
    }
    await page.locator('#interaction').click();
    const metrics = await page.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      document.dispatchEvent(new Event('pureview-perf'));
      const navigation = performance.getEntriesByType('navigation')[0];
      return { ...window.metrics, stages: JSON.parse(document.documentElement.getAttribute('data-pureview-perf') ?? '{}'),
        dcl: navigation.domContentLoadedEventEnd, load: navigation.loadEventEnd,
        network: performance.getEntriesByType('resource').filter((entry) => entry.initiatorType === 'img').map((entry) => entry.duration) };
    });
    const offscreen = await readOffscreen() ?? {};
    const end = await cdp.send('Performance.getMetrics');
    const after = await processInfo();
    const cpuDelta = (kind) => {
      if (!processes || !after) return null;
      const seen = new Map(processes.processInfo.map(({ id, cpuTime }) => [id, cpuTime]));
      return +after.processInfo.filter((entry) => kind === 'gpu' ? /gpu/i.test(entry.type) : !/gpu/i.test(entry.type))
        .reduce((sum, entry) => sum + Math.max(0, entry.cpuTime - (seen.get(entry.id) ?? 0)), 0).toFixed(2);
    };
    const beforeValues = Object.fromEntries(start.metrics.map(({ name, value }) => [name, value]));
    const values = Object.fromEntries(end.metrics.map(({ name, value }) => [name, value]));
    const stages = Object.fromEntries(Object.entries({ ...offscreen, ...metrics.stages, 'queue.offscreen': offscreen.queue ?? [], 'queue.page': metrics.stages.queue ?? [] })
      .filter(([key]) => key !== 'queue').map(([key, values]) => [key, distribution(values)]));
    const hits = offscreen['cache.hit']?.length ?? 0;
    const accesses = hits + (offscreen['cache.miss']?.length ?? 0);
    if (label === 'cold') {
      const status = await worker.evaluate(() => chrome.runtime.sendMessage({ target: 'inference', type: 'status' }));
      assert.deepEqual(status, { state: 'ready', backend: gpu || hardware ? 'webgpu' : 'wasm' });
      if (hardware) {
        const adapter = await page.evaluate(async () => {
          const device = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
          return device && { vendor: device.info.vendor, architecture: device.info.architecture, fallback: device.info.isFallbackAdapter };
        });
        assert(adapter?.fallback === false, 'A hardware adapter is required for this run');
        console.error(`${name} hardware adapter: ${adapter.vendor} ${adapter.architecture}`);
      }
    }
    const row = { name, backend, label, preset: profileName, count, samplingStarted, samplingEnded: Date.now(), dcl: Math.round(metrics.dcl), load: Math.round(metrics.load),
      first: Math.round(Math.min(...metrics.reveals.map((image) => image.page))), visible: distribution(metrics.reveals.map((image) => image.page)),
      waitAfterLoad: distribution(metrics.reveals.map((image) => image.wait)), network: distribution(metrics.network),
      scheduleLag: distribution(metrics.lags), clickToFrame: distribution(metrics.clicks), longTasks: metrics.long.length,
      pageTaskMs: Math.round((values.TaskDuration >= beforeValues.TaskDuration ? values.TaskDuration - beforeValues.TaskDuration : values.TaskDuration) * 1000),
      heapMiB: +(values.JSHeapUsedSize / 1048576).toFixed(2), cpuSec: cpuDelta('cpu'), gpuProcessCpuSec: cpuDelta('gpu'),
      cache: { hits, accesses, disk: offscreen['cache.disk']?.length ?? 0, shared: offscreen['cache.shared']?.length ?? 0 }, stages };
    if (name !== '0.3.0' && label === 'browser-restart') {
      assert(row.cache.disk >= 1 && row.cache.hits === row.cache.accesses);
      assert(!Object.keys(stages).some((key) => key.startsWith('inference.') || key.startsWith('initialize.')));
    }
    console.log(JSON.stringify(row));
    for (const other of background) await other.close();
  }

  try {
    await launch();
    await workload('cold', 1, 'strict', 'single');
    await workload('warm-reload', 1, 'strict', 'single', { reload: true });
    if (!fast) {
      await workload('cold-bytes', 10, 'basic', 'basic');
      await workload('cold-bytes', 50, 'religious', 'religious');
      await workload('cold-bytes', 100, 'strict', 'dense');
      await workload('warm-reload', 100, 'strict', 'dense', { reload: true });
      await workload('infinite-scroll', 10, 'custom', 'scroll', { scroll: true });
      await workload('competing-tabs', 10, 'strict', 'tabs', { tabs: true });
    } else await workload('cold-bytes', 10, 'strict', 'dense');
    await context.close();
    await launch();
    await workload('browser-restart', 1, 'strict', 'single');
    await workload('protection-off', fast ? 10 : 100, 'strict', 'control', { off: true });
  } finally { await context?.close(); }
}

try {
  if (!currentOnly && (compare || fast || baselineOnly)) {
    const baselineDir = process.env.PV_PERF_BASELINE ?? '.cache/baseline-0.5.0/chrome-desktop';
    const baselineSource = process.env.PV_PERF_BASELINE_SOURCE ?? '.cache/source-0.5.0/src';
    const baseline = await profilingBuild({ src: baselineSource, dist: baselineDir, out: `.cache/perf-baseline-${backend}` });
    await run(JSON.parse(await readFile(resolve(baselineDir, 'manifest.json'), 'utf8')).version, baseline);
  }
  if (!baselineOnly && (!fast || compare || currentOnly)) {
    const current = await profilingBuild({ out: `.cache/perf-current-${backend}`, forceGpu: gpu });
    const version = JSON.parse(await readFile(resolve(current, 'manifest.json'), 'utf8')).version;
    assert(version);
    await run(version, current);
  }
} finally { server.close(); }
