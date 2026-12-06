import { extension } from './extension-api.ts';
import type { InferenceTransport, WorkerReply, WorkerRequest } from './inference-protocol.ts';

const idleTime = 45_000;
let worker: Worker | undefined;
let idle: ReturnType<typeof setTimeout> | undefined;
let sequence = 0;
const pending = new Map<number, { resolve: (result: WorkerReply['result']) => void; reject: (reason: Error) => void }>();
const scans = new Set<number>();

function stop(current: Worker, reason: string) {
  if (current !== worker) return;
  clearTimeout(idle);
  current.terminate();
  worker = undefined;
  for (const request of pending.values()) request.reject(new Error(reason));
  pending.clear();
  scans.clear();
}

function create() {
  const current = new Worker(extension.runtime.getURL('inference-worker.js'), { type: 'module' });
  current.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
    if (current !== worker) return;
    pending.get(data.token)?.resolve(data.result);
  };
  current.onerror = () => stop(current, 'Inference worker stopped');
  current.onmessageerror = () => stop(current, 'Inference worker message could not be read');
  return current;
}

function request<T extends WorkerReply['result']>(current: Worker, command: WorkerRequest['command'], signal?: AbortSignal): Promise<T> {
  const token = ++sequence;
  const scanning = command.type === 'analyze';
  const lifetime = AbortSignal.timeout(scanning ? 90_000 : 5_000);
  const combined = signal ? AbortSignal.any([signal, lifetime]) : lifetime;
  if (scanning) {
    clearTimeout(idle);
    scans.add(token);
  }
  let onAbort: () => void;
  return new Promise<WorkerReply['result']>((resolve, reject) => {
    combined.throwIfAborted();
    onAbort = () => {
      if (scanning && lifetime.aborted) stop(current, 'Inference worker timed out');
      reject(combined.reason);
    };
    combined.addEventListener('abort', onAbort, { once: true });
    pending.set(token, { resolve, reject });
    const bytes = command.type === 'analyze' && 'bytes' in command.source ? command.source.bytes : undefined;
    current.postMessage({ token, command } satisfies WorkerRequest, bytes instanceof ArrayBuffer ? [bytes] : []);
  }).finally(() => {
    combined.removeEventListener('abort', onAbort);
    pending.delete(token);
    if (scanning) {
      scans.delete(token);
      if (worker === current && !scans.size) idle = setTimeout(() => stop(current, 'Inference worker idle'), idleTime);
    }
  }) as Promise<T>;
}

export const inference: InferenceTransport = {
  analyze(scan, signal) {
    signal.throwIfAborted();
    worker ??= create();
    return request(worker, scan, signal);
  },
  async status() {
    if (!worker) return { state: 'idle' };
    return request(worker, { type: 'status' });
  },
  control(command) {
    worker?.postMessage({ command } satisfies WorkerRequest);
  },
};
