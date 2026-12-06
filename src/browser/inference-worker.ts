import * as ort from 'onnxruntime-web/wasm';
import { dispatchInference } from './inference.ts';
import type { WorkerReply, WorkerRequest } from './inference-protocol.ts';

ort.env.wasm.numThreads = 1;
const worker = globalThis as typeof globalThis & { postMessage(reply: WorkerReply): void };
worker.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  const result = await dispatchInference(data.command);
  if (data.token !== undefined && result) worker.postMessage({ token: data.token, result });
};
