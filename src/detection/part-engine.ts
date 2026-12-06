import * as ort from 'onnxruntime-web/webgpu';
import { jointsFromOutput, minimumSkinEvidence, partRegions, poseLayout, poseSize, segmentEvidence, segmentSize } from './parts.ts';
import { mapPoseWindow, strictEvidence, strictParts, type PoseWindow } from './strict-parts.ts';
import type { Parts } from '../core/protection.ts';
import { Raster } from './raster.ts';

class WasmModel {
  private session?: ort.InferenceSession;
  private retryAt = 0;

  constructor(private readonly modelUrl: string) {}

  async run<T>(input: ort.Tensor, expected: number[], consume: (data: Float32Array) => T): Promise<T> {
    try {
      if (Date.now() < this.retryAt) throw new Error('Model retry delayed');
      this.session ??= await ort.InferenceSession.create(this.modelUrl, { executionProviders: ['wasm'] });
      const result = await this.session.run({ [this.session.inputNames[0]]: input });
      const output = result[this.session.outputNames[0]];
      try {
        if (!(output.data instanceof Float32Array) || output.dims.join(',') !== expected.join(',')) throw new Error('Unexpected output shape');
        return consume(output.data);
      } finally { output.dispose(); }
    } catch (error) {
      if (this.retryAt <= Date.now()) this.retryAt = Date.now() + 5_000;
      if (this.session) await this.session.release().catch(() => undefined);
      this.session = undefined;
      throw error;
    } finally { input.dispose(); }
  }
}

function pixels(raster: Raster, bitmap: ImageBitmap, width: number, height: number, imageWidth: number, imageHeight: number, window?: PoseWindow) {
  return raster.read(width, height, (ctx) => {
    if (window) {
      if (window.rotate) {
        ctx.translate(imageWidth, 0);
        ctx.rotate(Math.PI / 2);
      }
      ctx.drawImage(bitmap, window.x * bitmap.width, window.y * bitmap.height, window.width * bitmap.width,
        window.height * bitmap.height, 0, 0, window.rotate ? imageHeight : imageWidth, window.rotate ? imageWidth : imageHeight);
    } else ctx.drawImage(bitmap, 0, 0, imageWidth, imageHeight);
  });
}

function rgb<T extends Float32Array | Int32Array>(rgba: Uint8ClampedArray, values: T, divisor: number): T {
  for (let from = 0, i = 0; from < rgba.length; from += 4, i += 3) {
    values[i] = rgba[from] / divisor;
    values[i + 1] = rgba[from + 1] / divisor;
    values[i + 2] = rgba[from + 2] / divisor;
  }
  return values;
}

export class HumanParts {
  private readonly segmentation: WasmModel;
  private readonly pose: WasmModel;
  private segmentRaster?: Raster;
  private poseRaster?: Raster;
  private segmentInput?: Float32Array<ArrayBuffer>;
  private poseInput?: Int32Array<ArrayBuffer>;

  constructor(segmentationUrl: string, poseUrl: string) {
    this.segmentation = new WasmModel(segmentationUrl);
    this.pose = new WasmModel(poseUrl);
  }

  private async runPose(bitmap: ImageBitmap, layout: ReturnType<typeof poseLayout>, window?: PoseWindow) {
    const raster = this.poseRaster ??= new Raster();
    const input = this.poseInput ??= new Int32Array(poseSize * poseSize * 3);
    const image = pixels(raster, bitmap, layout.width, layout.height, layout.x * poseSize, layout.y * poseSize, window);
    const values = rgb(image, input.subarray(0, layout.width * layout.height * 3), 1);
    return this.pose.run(new ort.Tensor('int32', values, [1, layout.height, layout.width, 3]), [1, 6, 56], (data) => data.slice());
  }

  async analyze(bitmap: ImageBitmap, level: 1 | 2 | 3, signal: AbortSignal): Promise<{ parts: Parts; retry: boolean }> {
    const raster = this.segmentRaster ??= new Raster();
    const input = this.segmentInput ??= new Float32Array(segmentSize * segmentSize * 3);
    const image = pixels(raster, bitmap, segmentSize, segmentSize, segmentSize, segmentSize);
    const values = rgb(image, input, 255);
    const evidence = await this.segmentation.run(new ort.Tensor('float32', values, [1, segmentSize, segmentSize, 3]),
      [1, segmentSize, segmentSize, 6], (data) => segmentEvidence(data, level === 3));
    const layout = poseLayout(bitmap.width, bitmap.height);
    let subjects: ReturnType<typeof jointsFromOutput> = [];
    let output: Float32Array | undefined;
    let retry = false;
    if (level >= 2 && evidence.skinPixels >= minimumSkinEvidence) {
      signal.throwIfAborted();
      try {
        output = await this.runPose(bitmap, layout);
        subjects = jointsFromOutput(output, layout);
      } catch { retry = true; }
    }
    const result = partRegions(evidence, level === 1 ? 1 : 2, layout, subjects);
    if (level === 3) {
      const pixels = strictEvidence(evidence);
      const candidates = output ? jointsFromOutput(output, layout, .19) : [];
      let fused = strictParts(pixels, layout, candidates);
      if (fused.rescue && !retry) {
        const window = fused.rescue;
        const width = window.width * bitmap.width;
        const height = window.height * bitmap.height;
        const crop = window.rotate ? poseLayout(height, width) : poseLayout(width, height);
        signal.throwIfAborted();
        try {
          const refined = jointsFromOutput(await this.runPose(bitmap, crop, window), crop, .25)
            .map((joints) => mapPoseWindow(joints, window, crop, layout));
          const revised = strictParts(pixels, layout, [...candidates, ...refined]);
          if (revised.unmatched < fused.unmatched) fused = revised;
        } catch { /* Primary evidence still supports local concealment. */ }
      }
      return { parts: { ...result, level, coverage: fused.regions, coverageIncomplete: fused.incomplete }, retry };
    }
    return { parts: result, retry };
  }
}
