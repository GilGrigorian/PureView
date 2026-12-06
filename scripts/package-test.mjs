import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';
import { chromeDist, firefoxDist } from './artifacts.mjs';

const manifest = async (artifact) => JSON.parse(await readFile(`${artifact}/manifest.json`, 'utf8'));
const chromium = await manifest(chromeDist);
const gecko = await manifest(firefoxDist);
const version = JSON.parse(await readFile('package.json', 'utf8')).version;
assert.equal(chromium.version, version);
assert.equal(gecko.version, version);
assert.deepEqual(await manifest('dist'), chromium);
assert.equal(chromium.background.service_worker, 'background.js');
assert(chromium.permissions.includes('offscreen'));
assert.deepEqual(gecko.background, { scripts: ['background.js'] });
assert.deepEqual(gecko.permissions, ['storage']);
assert.equal(gecko.browser_specific_settings.gecko.id, 'pureview@pureview-extension');
assert.deepEqual(gecko.browser_specific_settings.gecko.data_collection_permissions.required, ['none']);
assert(gecko.browser_specific_settings.gecko_android.strict_min_version);
assert.deepEqual(gecko.content_scripts, chromium.content_scripts);
assert.match(gecko.content_security_policy.extension_pages, /'wasm-unsafe-eval'/);

const xpi = unzipSync(await readFile(`dist/pureview-${version}-firefox-android.xpi`));
assert.deepEqual(JSON.parse(Buffer.from(xpi['manifest.json']).toString()), gecko);
assert(xpi['inference-worker.js']);
assert(xpi['runtime/ort-wasm-simd-threaded.wasm']);
for (const file of ['LICENSE', 'source.html', 'privacy.md', 'privacy-he.md', 'privacy-ar.md', 'licenses/NudeNet-LICENSE.txt', 'licenses/Apache-2.0.txt',
  'licenses/ONNX-Runtime-LICENSE.txt', 'licenses/ONNX-Runtime-ThirdPartyNotices.txt']) assert(xpi[file], `Missing ${file}`);
assert(!xpi['offscreen.js']);
assert(!Object.keys(xpi).some((file) => file.startsWith('test/') || file.startsWith('META-INF/')));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
for (const model of ['nudenet-320n.onnx', 'selfie-multiclass.onnx', 'movenet-multipose.onnx']) {
  const key = `model/${model}`;
  assert.equal(digest(xpi[key]), digest(await readFile(`${chromeDist}/${key}`)));
  assert.equal(digest(xpi[key]), digest(await readFile(`assets/${model}`)));
}
console.log(`Verified Chromium and Gecko manifests, the unsigned XPI, and all three model checksums for ${version}.`);
