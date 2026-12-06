import { LocalCache } from '../core/cache.ts';
import { decodeBytes, ImageLimitError, readImageBytes, staticImageType } from '../core/image-bytes.ts';
import type { Analysis, PartLevel, Parts } from '../core/protection.ts';
import { QueueFullError, WorkQueue } from '../core/queue.ts';
import { NudeNet } from '../detection/engine.ts';
import { HumanParts } from '../detection/part-engine.ts';
import { preprocess } from '../detection/preprocess.ts';
import { coversLevel, DetectionStore, type DetectionRecord } from './detection-store.ts';
import type { AnalysisResult, ImageSource } from './messages.ts';
import type { InferenceCommand } from './inference-protocol.ts';

declare const __PUREVIEW_MOBILE__: boolean;
const mobile = typeof __PUREVIEW_MOBILE__ !== 'undefined' && __PUREVIEW_MOBILE__;
const asset = (path: string) => new URL(path, globalThis.location.href).href;
const engine = new NudeNet(asset('model/nudenet-320n.onnx'), asset('runtime/'), !mobile);
const humanParts = new HumanParts(asset('model/selfie-multiclass.onnx'), asset('model/movenet-multipose.onnx'));
const cache = new LocalCache<DetectionRecord>(256, 20 * 60_000);
const acquisitions = new WorkQueue(mobile ? 1 : navigator.hardwareConcurrency >= 8 ? 3 : 2, mobile ? 8 : 16);
const inference = new WorkQueue(1, 16);
const jobs = new Map<string, { controller: AbortController; priority: number; key?: string }>();
let store: Promise<DetectionStore | undefined> | undefined;
const lookups = new Map<string, Promise<DetectionRecord | undefined>>();

type Flight = {
  controller: AbortController;
  level: PartLevel;
  priority: number;
  clients: number;
  result: Promise<DetectionRecord>;
};
const flights = new Map<string, Flight>();

async function getBytes(source: ImageSource, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  if ('bytes' in source) return typeof source.bytes === 'string' ? decodeBytes(source.bytes) : new Uint8Array(source.bytes);
  const response = await fetch(source.url, {
    method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
  return readImageBytes(response);
}

async function lookup(key: string, disk: DetectionStore | undefined): Promise<DetectionRecord | undefined> {
  const local = cache.get(key);
  if (local || !disk) return local;
  const running = lookups.get(key);
  if (running) return running;
  const task = disk.get(key).then((record) => {
    const newer = cache.get(key);
    if (newer) return newer;
    if (record) cache.set(key, record);
    return record;
  }, () => undefined).finally(() => lookups.delete(key));
  lookups.set(key, task);
  return task;
}

async function compute(key: string, bytes: Uint8Array<ArrayBuffer>, mime: string, flight: Flight,
  disk: DetectionStore | undefined, fallback: DetectionRecord | undefined): Promise<DetectionRecord> {
  const { signal } = flight.controller;
  const previous = cache.get(key) ?? fallback;
  signal.throwIfAborted();
  let bitmap: ImageBitmap | undefined;
  const decode = async () => bitmap ??= await createImageBitmap(new Blob([bytes], { type: mime }));
  try {
    let analysis: Analysis | undefined = previous?.analysis;
    if (!analysis) {
      const image = await decode();
      const { width, height } = image;
      const pixels = preprocess(image);
      if (!flight.level) { image.close(); bitmap = undefined; }
      signal.throwIfAborted();
      analysis = await engine.analyze(pixels, width, height);
      cache.set(key, { analysis });
    }
    let parts: Parts | undefined = previous?.parts;
    const level = flight.level;
    if (!signal.aborted && level && (parts?.level ?? 0) < level) {
      try {
        const result = await humanParts.analyze(await decode(), level, signal);
        parts = result.retry ? { ...result.parts, transient: true } : result.parts;
      } catch { parts = { level, regions: [], uncertainFrom: 1, transient: true }; }
    }
    const record = { analysis, parts: parts?.transient ? previous?.parts : parts };
    cache.set(key, record);
    bitmap?.close();
    bitmap = undefined;
    if (!previous || previous.parts !== record.parts) await disk?.set(key, record).catch(() => undefined);
    return { analysis, parts };
  } finally { bitmap?.close(); }
}

function join(flight: Flight, signal: AbortSignal): Promise<DetectionRecord> {
  flight.clients++;
  let cancel: () => void;
  return new Promise<DetectionRecord>((resolve, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
    void flight.result.then(resolve, reject);
  }).finally(() => {
    signal.removeEventListener('abort', cancel);
    if (--flight.clients === 0) flight.controller.abort();
  });
}

function result(record: DetectionRecord, level: PartLevel): AnalysisResult {
  return { outcome: 'ok', analysis: level && record.parts ? { ...record.analysis, parts: record.parts } : record.analysis };
}

async function analyze(id: string, source: ImageSource, job: NonNullable<ReturnType<typeof jobs.get>>, level: PartLevel): Promise<AnalysisResult> {
  const { signal } = job.controller;
  const prepared = await acquisitions.submit(id, job.priority, signal, async () => {
    const bytes = await getBytes(source, signal).catch((error: unknown) => {
      if (mobile && !(error instanceof ImageLimitError)) throw error;
      return undefined;
    });
    if (!bytes || signal.aborted) return;
    const mime = staticImageType(bytes);
    if (!mime) return;
    const disk = await (store ??= DetectionStore.open().catch(() => undefined));
    signal.throwIfAborted();
    const fingerprint = await disk?.fingerprint(bytes).catch(() => undefined);
    const hash = fingerprint ?? await crypto.subtle.digest('SHA-256', bytes);
    const key = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
    return { bytes, mime, key, disk: fingerprint ? disk : undefined };
  });
  if (!prepared) return { outcome: 'unsupported' };
  const { bytes, mime, key, disk } = prepared;
  job.key = key;
  for (;;) {
    signal.throwIfAborted();
    const cached = await lookup(key, disk);
    signal.throwIfAborted();
    if (cached && coversLevel(cached, level)) return result(cached, level);
    let flight = flights.get(key);
    const priority = job.priority;
    if (flight && !flight.controller.signal.aborted) {
      if (level > flight.level) flight.level = level;
      if (priority < flight.priority) {
        flight.priority = priority;
        inference.reprioritize(key, priority);
      }
    } else {
      const next: Flight = { controller: new AbortController(), level, priority, clients: 0, result: undefined! };
      next.result = inference.submit(key, priority, next.controller.signal, () => compute(key, bytes, mime, next, disk, cached))
        .finally(() => { if (flights.get(key) === next) flights.delete(key); });
      flight = next;
      flights.set(key, next);
    }
    const record = await join(flight, signal);
    if (coversLevel(record, level)) return result(record, level);
  }
}

export function dispatchInference(message: InferenceCommand) {
  if (message.type === 'status') return engine.status;
  if (message.type === 'cancel') { jobs.get(message.id)?.controller.abort(); return; }
  if (message.type === 'prioritize') {
    const job = jobs.get(message.id);
    if (job) {
      job.priority = 0;
      acquisitions.reprioritize(message.id, 0);
      const flight = job.key ? flights.get(job.key) : undefined;
      if (job.key && flight) { flight.priority = 0; inference.reprioritize(job.key, 0); }
    }
    return;
  }
  if (message.type !== 'analyze' || jobs.has(message.id)) return;
  const id = message.id;
  const level = message.parts === 1 || message.parts === 2 || message.parts === 3 ? message.parts : 0;
  const priority = message.priority === 0 ? 0 : message.priority === 1 ? 1 : 2;
  const job = { controller: new AbortController(), priority };
  jobs.set(id, job);
  return analyze(id, message.source, job, level).catch((error: unknown): AnalysisResult => ({
    outcome: error instanceof QueueFullError ? 'busy' : 'error',
  }))
    .finally(() => jobs.delete(id));
}
