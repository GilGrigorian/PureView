import * as ort from 'onnxruntime-web/webgpu';
import { type Analysis } from '../core/protection.ts';
import { modelSize, unpackDetections } from './postprocess.ts';

declare const __PUREVIEW_FORCE_WEBGPU__: boolean;

export type ModelStatus = { state: 'idle' | 'loading' | 'ready' | 'error'; backend?: 'webgpu' | 'wasm' };

export class NudeNet {
  private session?: ort.InferenceSession;
  private gpu = true;
  private retryAt = 0;
  status: ModelStatus = { state: 'idle' };

  constructor(private readonly modelUrl: string, wasmBase: string, useGpu = true) {
    ort.env.wasm.numThreads = globalThis.crossOriginIsolated && typeof SharedArrayBuffer === 'function'
      ? Math.max(1, Math.min(3, Math.floor(navigator.hardwareConcurrency / 2))) : 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmPaths = wasmBase;
    this.gpu = useGpu && 'gpu' in navigator;
  }

  private async load(): Promise<ort.InferenceSession> {
    if (this.session) return this.session;
    if (Date.now() < this.retryAt) throw new Error('Model retry delayed');
    this.status = { state: 'loading' };
    if (this.gpu) {
      try {
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) throw new Error('No WebGPU adapter');
        const legacy = adapter as GPUAdapter & { isFallbackAdapter?: boolean; requestAdapterInfo?(): Promise<GPUAdapterInfo> };
        const info = adapter.info ?? await legacy.requestAdapterInfo?.().catch(() => undefined);
        if (!__PUREVIEW_FORCE_WEBGPU__ && ((info?.isFallbackAdapter ?? legacy.isFallbackAdapter)
          || (info && /swiftshader|llvmpipe|software/i.test(`${info.vendor} ${info.architecture} ${info.description}`)))) {
          throw new Error('Software WebGPU adapter');
        }
        ort.env.webgpu.adapter = adapter;
        this.session = await ort.InferenceSession.create(this.modelUrl, { executionProviders: ['webgpu', 'wasm'] });
        this.status = { state: 'ready', backend: 'webgpu' };
        return this.session;
      } catch { this.gpu = false; }
    }
    try {
      this.session = await ort.InferenceSession.create(this.modelUrl, { executionProviders: ['wasm'] });
      this.status = { state: 'ready', backend: 'wasm' };
      return this.session;
    } catch (error) {
      this.status = { state: 'error' };
      this.retryAt = Date.now() + 5_000;
      throw error;
    }
  }

  private async run(input: ort.Tensor) {
    const session = await this.load();
    const results = await session.run({ [session.inputNames[0]]: input });
    return results[session.outputNames[0]];
  }

  async analyze(input: Float32Array<ArrayBuffer>, width: number, height: number): Promise<Analysis> {
    const tensor = new ort.Tensor('float32', input, [1, 3, modelSize, modelSize]);
    try {
      const output = await this.run(tensor).catch(async (error: unknown) => {
        if (this.status.backend !== 'webgpu') {
          if (this.session) {
            await this.session.release().catch(() => undefined);
            this.session = undefined;
            this.status = { state: 'error' };
            this.retryAt = Date.now() + 5_000;
          }
          throw error;
        }
        await this.session?.release().catch(() => undefined);
        this.session = undefined;
        this.gpu = false;
        return this.run(tensor);
      });
      try {
        if (!(output.data instanceof Float32Array)) throw new Error('Unexpected tensor type');
        return { width, height, detections: unpackDetections(output.data, output.dims, width, height) };
      } finally { output.dispose(); }
    } finally { tensor.dispose(); }
  }
}
