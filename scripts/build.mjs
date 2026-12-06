import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'esbuild';
import { zipSync } from 'fflate';
import { chromeDist, firefoxDist } from './artifacts.mjs';
import { logo } from './png.mjs';
import { detectionRevision } from './model-revision.mjs';

const models = {
  'nudenet-320n.onnx': 'c15d8273adad2d0a92f014cc69ab2d6c311a06777a55545f2c4eb46f51911f0f',
  'selfie-multiclass.onnx': '35ec1ecd9ee7f85073c99c00020b7f6751b69506eeacf683bc8665f6117f85b0',
  'movenet-multipose.onnx': '60f724a56f0119d22d2afcf530019db307c77d4ea598eb5bd53bb65afe93930d',
};

const chromium = JSON.parse(await readFile('extension/manifest.json', 'utf8'));
const firefox = {
  ...chromium,
  permissions: ['storage'],
  background: { scripts: ['background.js'] },
  browser_specific_settings: {
    gecko: { id: 'pureview@pureview-extension', strict_min_version: '140.0', data_collection_permissions: { required: ['none'] } },
    gecko_android: { strict_min_version: '142.0' },
  },
  content_security_policy: {
    extension_pages: "script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; object-src 'none'; base-uri 'none'",
  },
};
for (const key of ['minimum_chrome_version', 'cross_origin_opener_policy', 'cross_origin_embedder_policy']) delete firefox[key];
const staticFiles = ['popup.html', 'options.html', 'source.html', 'ui.css', 'content.css'];
const revision = await detectionRevision('src', 'assets');
const weights = await Promise.all(Object.entries(models).map(async ([file, expected]) => {
  const bytes = await readFile(`assets/${file}`);
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw new Error(`Model checksum mismatch for ${file}`);
  return { file, bytes };
}));

async function bundle(outdir, manifest, mobile) {
  await Promise.all(['model', 'runtime', 'icons', 'licenses'].map((dir) => mkdir(join(outdir, dir), { recursive: true })));
  const options = { outdir, bundle: true, target: mobile ? 'firefox140' : 'chrome116', minify: true, legalComments: 'inline',
    define: { __PUREVIEW_CACHE_VERSION__: JSON.stringify(revision), __PUREVIEW_FORCE_WEBGPU__: 'false', __PUREVIEW_MOBILE__: String(mobile) } };
  const ort = mobile ? 'ort-wasm-simd-threaded' : 'ort-wasm-simd-threaded.asyncify';
  const runtime = mobile ? { 'inference-worker': 'src/browser/inference-worker.ts' } : { offscreen: 'src/browser/offscreen.ts' };
  const assets = mobile ? staticFiles : [...staticFiles, 'offscreen.html'];
  await Promise.all([
    writeFile(join(outdir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n'),
    ...assets.map((file) => cp(`extension/${file}`, join(outdir, file))),
    ...['mjs', 'wasm'].map((ext) => cp(`node_modules/onnxruntime-web/dist/${ort}.${ext}`, join(outdir, 'runtime', `${ort}.${ext}`))),
    ...[16, 32, 48, 128].map((size) => writeFile(join(outdir, 'icons', `${size}.png`), logo(size))),
    ...weights.map(({ file, bytes }) => writeFile(join(outdir, 'model', file), bytes)),
    ...['NudeNet-LICENSE.txt', 'NudeNet-MODEL.md'].map((file) => cp(`assets/${file}`, join(outdir, 'licenses', file))),
    ...['privacy.md', 'privacy-he.md', 'privacy-ar.md'].map((file) => cp(`docs/${file}`, join(outdir, file))),
    cp('LICENSE', join(outdir, 'LICENSE')),
    cp('licenses', join(outdir, 'licenses'), { recursive: true }),
    build({ ...options, entryPoints: { content: 'src/browser/content.ts',
      background: mobile ? 'src/browser/background-gecko.ts' : 'src/browser/background-chromium.ts' }, format: 'iife' }),
    build({ ...options, entryPoints: { ...runtime, ui: 'src/ui/index.ts' }, format: 'esm',
      alias: mobile ? { 'onnxruntime-web/webgpu': 'onnxruntime-web/wasm' } : {},
      conditions: ['onnxruntime-web-use-extern-wasm'] }),
  ]);
}

await Promise.all([bundle(chromeDist, chromium, false), bundle(firefoxDist, firefox, true)]);
// Existing unpacked Chromium installs keep the same ID and storage when reloaded from dist/.
await Promise.all((await readdir(chromeDist)).map((file) => cp(join(chromeDist, file), join('dist', file), { recursive: true })));
const entries = (await readdir(firefoxDist, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name).slice(firefoxDist.length + 1).replaceAll('\\', '/')).sort();
const files = Object.fromEntries(await Promise.all(entries.map(async (file) => [file, await readFile(join(firefoxDist, file))])));
const xpi = `dist/pureview-${firefox.version}-firefox-android.xpi`;
await writeFile(xpi, zipSync(files, { level: 6, mtime: new Date(2020, 0, 1) }));
console.log(`Built Chromium in ${chromeDist} and Firefox in ${firefoxDist}.\nFirefox development package: ${xpi}`);
