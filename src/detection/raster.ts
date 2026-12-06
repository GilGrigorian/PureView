export class Raster {
  private readonly canvas = new OffscreenCanvas(1, 1);
  private readonly ctx = this.canvas.getContext('2d', { alpha: false, willReadFrequently: true });

  read(width: number, height: number, draw: (context: OffscreenCanvasRenderingContext2D) => void): Uint8ClampedArray {
    const { canvas, ctx } = this;
    if (!ctx) throw new Error('No preprocessing canvas');
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingQuality = 'high';
    draw(ctx);
    return ctx.getImageData(0, 0, width, height).data;
  }
}
