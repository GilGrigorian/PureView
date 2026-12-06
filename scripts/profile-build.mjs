import { cp, readFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { build } from 'esbuild';
import { detectionRevision } from './model-revision.mjs';
import { chromeDist } from './artifacts.mjs';

const helper = `
const pvTimeline = globalThis.__pureviewTimeline ??= Object.create(null);
function pvRecord(name, elapsed = 1) { (pvTimeline[name] ??= []).push(elapsed); }
function pvMeasure(name, work) {
  const start = performance.now();
  const done = () => pvRecord(name, performance.now() - start);
  try {
    const result = work();
    if (result && typeof result.finally === 'function') return result.finally(done);
    done(); return result;
  } catch (error) { done(); throw error; }
}
`;

function instrument(name, source) {
  const replace = (from, to) => { source = source.replace(from, to); };
  const wrap = (pattern, metric) => replace(pattern, (expression) => `pvMeasure(${JSON.stringify(metric)}, () => ${expression})`);
  switch (name) {
    case 'queue.ts':
      replace('return new Promise((resolve, reject) => {', 'const queuedAt = performance.now(); return new Promise((resolve, reject) => {');
      replace('start: async () => {', "start: async () => { pvRecord('queue', performance.now() - queuedAt);");
      break;
    case 'content.ts':
      wrap(/loadSource\(source, signal\)/g, 'acquisition.page');
      wrap(/maskPlan\(analysis, modesty\)/g, 'mask.plan');
      wrap(/masks\.render\(element, regions, padding, full\)/g, 'mask.paint');
      source += `\ndocument.addEventListener('pureview-perf', () => {
        document.documentElement.setAttribute('data-pureview-perf', JSON.stringify(pvTimeline));
        for (const key of Object.keys(pvTimeline)) delete pvTimeline[key];
      });`;
      break;
    case 'offscreen.ts':
    case 'inference.ts':
      wrap(/createImageBitmap\(new Blob\(\[bytes\], \{ type: mime \}\)\)/g, 'download.decode');
      wrap(/getBytes\(source, signal\)/g, 'acquisition.offscreen');
      wrap(/preprocess\(image\)/g, 'preprocess.nudenet');
      replace('let bitmap: ImageBitmap | undefined;', `pvRecord(cache.get(key) && (!level || (partsCache.get(key)?.level ?? 0) >= level) ? 'cache.hit' : 'cache.miss');
        let bitmap: ImageBitmap | undefined;`);
      if (source.includes('const prepared = await acquisitions.submit')) {
        replace(/pvRecord\(cache\.get\(key\).*?\);[\s\n]*let bitmap:/, 'let bitmap:');
        replace('const task = disk.get(key).then((record) => {', "const task = disk.get(key).then((record) => { if (record) pvRecord('cache.disk');");
        replace('const { bytes, mime, key, disk } = prepared;', 'const { bytes, mime, key, disk } = prepared; let benchmarkRead = false;');
        replace('if (cached && coversLevel(cached, level))', `if (!benchmarkRead) { pvRecord(coversLevel(cached, level) ? 'cache.hit' : 'cache.miss'); benchmarkRead = true; }
          if (cached && coversLevel(cached, level))`);
        replace('if (flight && !flight.controller.signal.aborted) {', "if (flight && !flight.controller.signal.aborted) { pvRecord('cache.shared');");
      }
      replace("if (message.type === 'status')", `if (message.type === 'performance-test') {
        reply(pvTimeline); for (const key of Object.keys(pvTimeline)) delete pvTimeline[key]; return;
      }
      if (message.type === 'status')`);
      if (name === 'inference.ts') {
        replace(`if (message.type === 'performance-test') {
        reply(pvTimeline); for (const key of Object.keys(pvTimeline)) delete pvTimeline[key]; return;
      }
      `, '');
      }
      replace('const result = dispatchInference(message);', `if (message.type === 'performance-test') {
        reply(pvTimeline); for (const key of Object.keys(pvTimeline)) delete pvTimeline[key]; return;
      }
      const result = dispatchInference(message);`);
      break;
    case 'engine.ts':
      wrap(/ort\.InferenceSession\.create\(this\.modelUrl, \{ executionProviders: \[[^\n]+\] \}\)/g, 'initialize.nudenet');
      wrap(/session\.run\(\{ \[session\.inputNames\[0\]\]: input \}\)/g, 'inference.nudenet');
      break;
    case 'part-engine.ts':
      replace(/ort\.InferenceSession\.create\(this\.modelUrl, \{ executionProviders: \['wasm'\] \}\)/g,
        (expression) => `pvMeasure(this.modelUrl.includes('selfie') ? 'initialize.segment' : 'initialize.pose', () => ${expression})`);
      replace(/this\.session\.run\(\{ \[this\.session\.inputNames\[0\]\]: input \}\)/g,
        (expression) => `pvMeasure(this.modelUrl.includes('selfie') ? 'inference.segment' : 'inference.pose', () => ${expression})`);
      wrap(/pixels\((?:raster, )?bitmap, segmentSize, segmentSize, segmentSize, segmentSize\)/g, 'preprocess.segment');
      wrap(/pixels\((?:raster, )?bitmap, layout\.width, layout\.height, layout\.x \* poseSize, layout\.y \* poseSize, window\)/g, 'preprocess.pose');
      break;
  }
  return helper + source;
}

export async function profilingBuild({ src = 'src', dist = chromeDist, out, forceGpu = false }) {
  const root = resolve(src);
  await cp(resolve(dist), resolve(out), { recursive: true });
  const plugin = { name: 'local-benchmark-spans', setup(builder) {
    builder.onLoad({ filter: /(?:content|offscreen|inference|queue|engine|part-engine)\.ts$/ }, async ({ path }) => ({
      contents: instrument(basename(path), await readFile(path, 'utf8')),
      loader: 'ts', resolveDir: dirname(path),
    }));
  } };
  const options = { outdir: out, target: 'chrome116', bundle: true, plugins: [plugin],
    nodePaths: [resolve('node_modules')], define: { __PUREVIEW_FORCE_WEBGPU__: String(forceGpu), __PUREVIEW_MOBILE__: 'false',
      __PUREVIEW_CACHE_VERSION__: JSON.stringify(await detectionRevision(src, resolve(dist, 'model'))) } };
  await Promise.all([
    build({ ...options, entryPoints: { content: resolve(root, 'browser/content.ts') }, format: 'iife' }),
    build({ ...options, entryPoints: { offscreen: resolve(root, 'browser/offscreen.ts') }, format: 'esm',
      conditions: ['onnxruntime-web-use-extern-wasm'] }),
  ]);
  return resolve(out);
}
