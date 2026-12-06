import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as ort from 'onnxruntime-web';
import { unpackDetections } from '../src/detection/postprocess.ts';

ort.env.wasm.numThreads = 1;
const start = performance.now();
const model = await readFile('assets/nudenet-320n.onnx');
const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] });
const loaded = performance.now();
const input = new ort.Tensor('float32', new Float32Array(320 * 320 * 3).fill(.32), [1, 3, 320, 320]);
const times = [];
try {
  for (let sample = 0; sample < 10; sample++) {
    const before = performance.now();
    const output = (await session.run({ [session.inputNames[0]]: input }))[session.outputNames[0]];
    times.push(Math.round(performance.now() - before));
    assert.deepEqual(output.dims, [1, 22, 2100]);
    assert(output.data.some((value) => value !== 0));
    assert(output.data.every(Number.isFinite));
    assert.deepEqual(unpackDetections(output.data, output.dims, 320, 320), []);
    output.dispose();
  }
} finally { input.dispose(); await session.release(); }
console.log(JSON.stringify({ provider: 'WASM, one thread', loadMs: Math.round(loaded - start), inferenceMs: times }));
