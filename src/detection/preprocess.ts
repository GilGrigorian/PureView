import { modelContentSize, modelSize } from './postprocess.ts';
import { Raster } from './raster.ts';

const pixels = modelSize * modelSize;
let raster: Raster | undefined;
const modelInput = new Float32Array(pixels * 3);

export function rgbaToRgb(rgba: Uint8ClampedArray, input = new Float32Array(pixels * 3)): Float32Array<ArrayBuffer> {
  for (let i = 0; i < pixels; i++) {
    input[i] = rgba[i * 4] / 255;
    input[i + pixels] = rgba[i * 4 + 1] / 255;
    input[i + pixels * 2] = rgba[i * 4 + 2] / 255;
  }
  return input;
}

export function preprocess(bitmap: ImageBitmap): Float32Array<ArrayBuffer> {
  const [width, height] = modelContentSize(bitmap.width, bitmap.height);
  const rgba = (raster ??= new Raster()).read(modelSize, modelSize, (ctx) => ctx.drawImage(bitmap, 0, 0, width, height));
  return rgbaToRgb(rgba, modelInput);
}
