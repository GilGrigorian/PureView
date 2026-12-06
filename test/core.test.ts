import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LocalCache } from '../src/core/cache.ts';
import { fitSize, mergeRegions, positionOffset, positioned, projectRegions } from '../src/core/geometry.ts';
import { decodeBytes, encodeBytes, readImageBytes, staticImageType } from '../src/core/image-bytes.ts';
import { failureDisposition, partLevel, presets, selectRegions, supportedCategories, type Detection } from '../src/core/protection.ts';
import { QueueFullError, WorkQueue } from '../src/core/queue.ts';
import { SourceRevision } from '../src/core/revision.ts';
import { SettingsStore, defaults, webOrigin, decodeSettings } from '../src/core/settings.ts';
import { remoteImageUrl, validSource } from '../src/browser/messages.ts';
import { coversLevel, readDetectionRecord, type DetectionRecord } from '../src/browser/detection-store.ts';
import { modelContentSize, unpackDetections } from '../src/detection/postprocess.ts';
import { rgbaToRgb } from '../src/detection/preprocess.ts';
import { partRegions, poseLayout, segmentEvidence, segmentSize, type Joint } from '../src/detection/parts.ts';
import { mapPoseWindow, strictEvidence, strictParts } from '../src/detection/strict-parts.ts';
import { composeStrictMask, maskPlan } from '../src/core/mask-plan.ts';
import { direction, locales } from '../src/ui/localization.ts';

const area = { x: 0, y: 0, width: 100, height: 100 };
const region = { x: .4, y: .2, width: .2, height: .4 };

test('cached evidence preserves strict coverage and satisfies lower tiers', () => {
  const record: DetectionRecord = {
    analysis: { width: 640, height: 480, detections: [{ ...region, score: .74, label: 'FACE_FEMALE' }] },
    parts: { level: 3, regions: [{ ...region, score: .68, category: 'hair' }], coverage: [{ ...region, candidates: 1, person: true }] },
  };
  const parsed = readDetectionRecord(JSON.stringify(record));
  assert.deepEqual(parsed, record);
  for (const level of [0, 1, 2, 3] as const) assert(coversLevel(parsed, level));
  assert(coversLevel({ analysis: record.analysis }, 0));
  assert(!coversLevel({ analysis: record.analysis }, 1));
  assert(!coversLevel(undefined, 0));
  assert.equal(readDetectionRecord(JSON.stringify({ ...record, parts: { ...record.parts, transient: true } })), undefined);
  assert.equal(readDetectionRecord(JSON.stringify({ ...record, parts: { ...record.parts, coverage: [] } }))?.parts?.level, 3);
  assert.equal(readDetectionRecord(JSON.stringify({ ...record, parts: { ...record.parts, coverage: [{ ...region, candidates: 0, person: true }] } })), undefined);
  assert.equal(readDetectionRecord(JSON.stringify({ analysis: { ...record.analysis, width: 0 } })), undefined);
  assert.equal(readDetectionRecord('{'), undefined);
});

test('preprocessing arranges RGB into normalized planar channels', () => {
  const pixels = new Uint8ClampedArray(320 * 320 * 4);
  pixels.set([255, 128, 32, 255]);
  const input = rgbaToRgb(pixels);
  assert.equal(input[0], 1);
  assert.equal(input[320 * 320], Math.fround(128 / 255));
  assert.equal(input[2 * 320 * 320], Math.fround(32 / 255));
  assert.deepEqual(modelContentSize(400, 200), [320, 160]);
});

test('model boxes undo right-bottom letterboxing and class-wise suppression', () => {
  const data = new Float32Array(22 * 3);
  data.set([160, 162, 160, 80, 82, 280, 160, 160, 160, 80, 80, 50]);
  data.set([.82, .56, .98], 7 * 3);
  const entries = unpackDetections(data, [1, 22, 3], 400, 200);
  assert.equal(entries.length, 1);
  assert.deepEqual({ ...entries[0], score: .82 }, { x: .25, y: .25, width: .5, height: .5, label: 'FEMALE_BREAST_EXPOSED', score: .82 });
  assert.throws(() => unpackDetections(data, [1, 20, 3], 400, 200), /output shape/);
});

test('presets select supported labels and strict fails closed', () => {
  const detection = (label: Detection['label'], score: number): Detection => ({ ...region, label, score });
  const model = [detection('BUTTOCKS_EXPOSED', .64), detection('BELLY_EXPOSED', .48), detection('BUTTOCKS_COVERED', .33), detection('FACE_FEMALE', 1)];
  const analysis = { width: 250, height: 200, detections: model };
  assert.deepEqual(selectRegions(analysis, presets.basic), [model[0]]);
  assert.equal(selectRegions(analysis, presets.religious).length, 2);
  assert.equal(selectRegions(analysis, presets.strict).length, 4);
  assert.equal(selectRegions(analysis, { ...presets.religious, sensitivity: 100 }).length, 3);
  assert.equal(failureDisposition(presets.strict), 'blocked');
  assert.equal(failureDisposition(presets.basic), 'clear');
  assert.equal(partLevel(presets.basic), 0);
  assert.equal(partLevel({ ...presets.basic, categories: ['hair'] }), 1);
  assert.equal(partLevel(presets.religious), 2);
  assert.equal(partLevel(presets.strict), 3);
  assert(!supportedCategories.has('swimwear'));
});

test('audience preference keeps ambiguous boxes and never uses hair as a gender cue', () => {
  const high = { ...region, score: .95, label: 'FACE_MALE' } as const;
  const ambiguous = { ...region, x: .05, score: .77, label: 'FACE_MALE' } as const;
  const hair = { ...region, category: 'hair', score: .95 } as const;
  const analysis = { width: 250, height: 200, detections: [high, ambiguous], parts: { level: 1 as const, regions: [hair] } };
  const modesty = { ...presets.strict, audience: 'women' as const };
  assert.deepEqual(selectRegions(analysis, modesty), [ambiguous, hair]);
  const conflicting = { ...high, label: 'FACE_FEMALE', score: .6 } as const;
  assert.deepEqual(selectRegions({ ...analysis, detections: [high, conflicting] }, modesty), [high, conflicting, hair]);
});

test('limb masks require both skin pixels and pose, and weak localization is recorded', () => {
  const size = segmentSize * segmentSize;
  const logits = new Float32Array(size * 6);
  for (let i = 0; i < size; i++) {
    const x = i % segmentSize / segmentSize;
    const y = Math.floor(i / segmentSize) / segmentSize;
    const label = x > .43 && x < .59 && y > .23 && y < .29 ? 2 : x > .28 && x < .34 && y > .12 && y < .20 ? 1 : 4;
    logits[i * 6 + label] = 8;
  }
  const evidence = segmentEvidence(logits);
  const layout = poseLayout(200, 200);
  const subject: Joint[] = Array.from({ length: 17 }, () => ({ x: 0, y: 0, score: 0 }));
  subject[5] = { x: .36, y: .26, score: .8 };
  subject[7] = { x: .62, y: .26, score: .8 };
  const output = partRegions(evidence, 2, layout, [subject]);
  assert(output.regions.some(({ category }) => category === 'arms'));
  assert(output.regions.some(({ category }) => category === 'hair'));
  assert(!output.regions.some(({ category, x }) => category === 'arms' && x < .40));
  assert.equal(partRegions(evidence, 2, layout, []).uncertainFrom, 2);
  assert.deepEqual(partRegions(evidence, 1, layout, []).regions.map(({ category }) => category), ['hair']);
});

test('overlapping mask boxes merge without covering a large diagonal gap', () => {
  const first = { x: 0, y: 0, width: .3, height: .3 };
  assert.deepEqual(mergeRegions([first, { ...first, x: .2 }]), [{ ...first, width: .5 }]);
  assert.equal(mergeRegions([first, { ...first, x: .23, y: .23 }]).length, 2);
});

test('isolated weak hair predictions do not create masks without corroborating head evidence', () => {
  const logits = new Float32Array(segmentSize * segmentSize * 6);
  for (let y = 10; y < 40; y++) for (let x = 10; x < 20; x++) logits[(y * segmentSize + x) * 6 + 1] = 1.1;
  const layout = poseLayout(200, 200);
  assert.equal(partRegions(segmentEvidence(logits), 1, layout, []).regions.length, 0);
});

test('Strict retains segmented skin without pose landmarks and keeps two people spatially separate', () => {
  const size = segmentSize * segmentSize;
  const logits = new Float32Array(size * 6);
  for (let i = 0; i < size; i++) {
    const x = i % segmentSize / segmentSize;
    const y = Math.floor(i / segmentSize) / segmentSize;
    const person = (x > .12 && x < .32) || (x > .64 && x < .82);
    const label = !person ? 0 : y > .3 && y < .5 ? 2 : y >= .5 && y < .7 ? 4 : y > .2 && y <= .3 ? 3 : 0;
    logits[i * 6 + label] = 8;
  }
  const layout = poseLayout(200, 200);
  const coverage = strictParts(strictEvidence(segmentEvidence(logits, true)), layout, []);
  assert(coverage.rescue);
  const analysis = { width: 200, height: 200, detections: [], parts: { level: 3 as const, regions: [], coverage: coverage.regions } };
  const covered = maskPlan(analysis, { ...presets.strict, padding: 0 });
  const covers = (x: number, y: number) => covered.regions.some((r) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height);
  assert(covers(.23, .4) && covers(.73, .4));
  assert(covers(.23, .53) && covers(.73, .53));
  assert(!covers(.55, .4) && !covers(.23, .24));
  assert(!covered.full);
});

test('ambiguous regions respect selected categories and full-image fallback is opt-in', () => {
  const mask = { ...region, candidates: (1 << 0) | (1 << 1), person: false };
  const analysis = { width: 100, height: 100, detections: [], parts: { level: 3 as const, regions: [], coverage: [mask] } };
  assert.equal(maskPlan(analysis, { ...presets.strict, categories: ['shoulders'] }).regions.length, 0);
  assert(!maskPlan(analysis, { ...presets.strict, categories: ['shoulders'] }).full);
  assert(maskPlan(analysis, { ...presets.strict, categories: ['shoulders'], fullOnUncertain: true }).full);
  assert(!maskPlan(analysis, { ...presets.strict, categories: ['feet'], fullOnUncertain: true }).full);
  assert(maskPlan(analysis, { ...presets.strict, categories: ['shoulders', 'arms'] }).regions.length > 0);
});

test('Strict closes seams between neighboring masks without joining separated subjects', () => {
  const row = { x: 6 / 64, y: 6 / 64, width: 7 / 64, height: 4 / 64 };
  const masks = composeStrictMask([row, { ...row, x: 14 / 64 }, { ...row, x: 40 / 64 }], 0);
  assert.equal(masks.length, 2);
  assert.deepEqual(masks[0], { ...row, width: 15 / 64 });
  const padded = composeStrictMask([row], 25)[0];
  assert(padded.x < row.x && padded.width > row.width);
});

test('pose landmarks map back to original coordinates after a rotated crop', () => {
  const original = poseLayout(1200, 600);
  const crop = poseLayout(400, 600);
  const [point] = mapPoseWindow([{ x: crop.x * .25, y: .5, score: .9 }], { x: .2, y: .1, width: .5, height: .5, rotate: true }, crop, original);
  assert.deepEqual(point, { x: .45, y: .2375, score: .9 });
});

test('projected regions follow CSS cropping, padding, DPR and scaling', () => {
  const cover = positioned(area, fitSize(400, 200, area, 'cover'), '75% 50%');
  assert.deepEqual(cover, { x: -75, y: 0, width: 200, height: 100 });
  assert.deepEqual(projectRegions([region], cover!, area, 0, 2), [{ x: 4.5, y: 19.5, width: 41, height: 41 }]);
  assert.deepEqual(fitSize(400, 200, area, 'contain'), [100, 50]);
  assert.deepEqual(fitSize(30, 20, area, 'scale-down'), [30, 20]);
  const bigger = { ...area, width: 200 };
  const resized = positioned(bigger, fitSize(400, 200, bigger, 'cover'), '75% 50%');
  assert.deepEqual(projectRegions([region], resized!, bigger, 10, 1), [{ x: 75, y: 15, width: 50, height: 50 }]);
  assert.deepEqual(positionOffset('top right', 100, 80), [100, 0]);
  assert.deepEqual(positionOffset('right 10px bottom 2px', 100, 80), [90, 78]);
  assert.deepEqual(positionOffset('calc(100% - 4px) 25%', 100, 80), [96, 20]);
});

test('a dynamic source invalidates in-flight results and identical observations do not requeue', () => {
  const revision = new SourceRevision();
  assert.equal(revision.replace('first'), true);
  const first = revision.attempt();
  assert.equal(revision.replace('first'), false);
  assert.equal(first.current(), true);
  assert.equal(revision.replace('second'), true);
  assert(first.signal.aborted);
  assert(!first.current());
  const second = revision.attempt();
  assert.equal(revision.replace('second', true), true);
  assert(!second.current());
});

test('local detection cache coalesces duplicates, expires, evicts and recovers from errors', async () => {
  let time = 0;
  let calls = 0;
  const cache = new LocalCache<number>(1, 100, () => time);
  const compute = async () => ++calls;
  assert.deepEqual(await Promise.all([cache.getOrCompute('x', compute), cache.getOrCompute('x', compute)]), [1, 1]);
  assert.equal(await cache.getOrCompute('x', compute), 1);
  time = 101;
  assert.equal(await cache.getOrCompute('x', compute), 2);
  await assert.rejects(cache.getOrCompute('y', () => Promise.reject(new Error('failed'))), /failed/);
  assert.equal(await cache.getOrCompute('y', compute), 3);
  assert.equal(await cache.getOrCompute('x', compute), 4);
});

test('queue bounds waiting work, promotes visible jobs, cancels obsolete work and recovers from failures', async () => {
  const queue = new WorkQueue(1, 3);
  const controller = new AbortController();
  const cancelled = new AbortController();
  const order: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const first = queue.submit('first', 0, controller.signal, () => gate);
  const prefetch = queue.submit('prefetch', 2, controller.signal, async () => { order.push('prefetch'); });
  const gone = queue.submit('gone', 1, cancelled.signal, async () => { order.push('gone'); });
  const visible = queue.submit('visible', 3, controller.signal, async () => { order.push('visible'); throw new Error('decode'); });
  await assert.rejects(queue.submit('over', 0, controller.signal, async () => undefined), QueueFullError);
  const visibleResult = assert.rejects(visible, /decode/);
  const goneResult = assert.rejects(gone, { name: 'AbortError' });
  cancelled.abort();
  queue.reprioritize('visible', 0);
  release();
  await Promise.all([first, visibleResult, goneResult, prefetch]);
  assert.deepEqual(order, ['visible', 'prefetch']);
});

test('local settings round-trip alongside an origin exception, with normalized legacy values', async () => {
  const data = new Map<string, unknown>();
  const store = new SettingsStore({
    get: async (keys) => Object.fromEntries(keys.map((key) => [key, data.get(key)])),
    set: async (values) => { for (const [key, value] of Object.entries(values)) data.set(key, value); },
    remove: async (key) => { data.delete(key); },
  });
  assert.deepEqual(await store.read(), { settings: defaults, siteEnabled: true });
  const origin = webOrigin('https://example.org/a?b=c')!;
  await store.choosePreset('strict');
  await Promise.all([store.updateModesty({ sensitivity: 137 }), store.setSite(origin, false)]);
  const custom = { ...presets.strict, sensitivity: 100 };
  assert.deepEqual(await store.read(origin), { settings: { ...defaults, preset: 'custom', modesty: custom, custom }, siteEnabled: false });
  assert.equal((await store.read('http://example.org')).siteEnabled, true);
  await store.setSite(origin, true);
  assert.equal((await store.read(origin)).siteEnabled, true);
  await assert.rejects(store.setSite('file:///example', false), /origin/);
  await store.choosePreset('basic');
  await store.choosePreset('custom');
  assert.deepEqual((await store.read()).settings.modesty, custom);
  await store.resetModesty();
  assert.deepEqual((await store.read()).settings, defaults);
  data.delete('modesty-profile');
  data.set('setting:preset', 'moderate');
  data.set('setting:padding', 22);
  const legacy = (await store.read()).settings;
  assert.equal(legacy.preset, 'custom');
  assert.equal(legacy.modesty.padding, 22);
});

test('byte limits and web source validation reject invalid inputs', async () => {
  const raw = new Uint8Array([0, 1, 255]);
  assert.deepEqual(decodeBytes(encodeBytes(raw)), raw);
  assert.deepEqual(await readImageBytes(new Response(raw)), raw);
  await assert.rejects(readImageBytes(new Response(raw, { headers: { 'content-length': '100000000' } })), /too large/);
  assert.equal(staticImageType(new Uint8Array(30)), undefined);
  assert.equal(remoteImageUrl('http://127.0.0.1/image.png', 'https://example.com/'), false);
  assert.equal(remoteImageUrl('https://user:secret@images.example.com/a.png', 'https://example.com/'), false);
  assert.equal(validSource({ url: 'https://images.example.com/a.png' }, 'https://example.com/'), true);
  assert.equal(validSource({ url: 'data:image/png;base64,test' }, 'https://example.com/'), false);
});

test('Firefox accepts only bounded encoded buffers from its own image messages', () => {
  const origin = 'https://example.com/';
  const bytes = new Uint8Array([255, 216, 255]).buffer;
  assert.equal(validSource({ bytes: structuredClone(bytes) }, origin, true), true);
  assert.equal(validSource({ bytes }, origin), false);
  assert.equal(validSource({ bytes: new Uint8Array(bytes) }, origin, true), false);
  assert.equal(validSource({ bytes: new ArrayBuffer(0) }, origin, true), false);
  assert.equal(validSource({ bytes: new ArrayBuffer(8 * 1024 * 1024 + 1) }, origin, true), false);
});

test('English, Hebrew and Arabic have complete interface keys and correct direction', () => {
  assert.deepEqual(Object.keys(locales.en).sort(), Object.keys(locales.he).sort());
  assert.equal(direction('en'), 'ltr');
  assert.equal(direction('he'), 'rtl');
  assert.equal(direction('ar'), 'rtl');
  assert.deepEqual(Object.keys(locales.en).sort(), Object.keys(locales.ar).sort());
  assert.equal(decodeSettings({ 'setting:language': 'ar' }).language, 'ar');
  assert.match(locales.ar.enabledStatus, /[\u0600-\u06ff]/);
  assert.match(locales.he.enabledStatus, /[\u0590-\u05ff]/);
});
