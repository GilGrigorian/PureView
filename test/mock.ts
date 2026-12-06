import { ImageMasks, readBackground, renderBackground } from '../src/browser/render.ts';
import { composeStrictMask } from '../src/core/mask-plan.ts';

const masks = new ImageMasks();
const regions = [
  { x: .3, y: .25, width: .2, height: .35 },
  { x: .68, y: .6, width: .13, height: .22 },
];
const seam = composeStrictMask([
  { x: 12 / 64, y: .25, width: 19 / 64, height: .25 },
  { x: .5, y: .25, width: 18 / 64, height: .25 },
], 0);

const images = Array.from(document.querySelectorAll('img'));
const render = () => {
  for (const image of images) {
    image.style.removeProperty('--pureview-filter');
    masks.render(image, image.id === 'mock-seam' ? seam : regions, 0, image.id === 'mock-full');
  }
  const element = document.getElementById('mock-background');
  const info = element && readBackground(element);
  if (element && info) renderBackground(element, info, { width: 240, height: 180, detections: [] }, regions, 0, false);
  document.documentElement.dataset.mockReady = 'true';
};

await Promise.all(images.map((image) => image.decode()));
render();
addEventListener('resize', render);
