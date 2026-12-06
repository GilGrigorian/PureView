import { intersect } from '../core/geometry.ts';
import { labels, minimumScore, type Detection, type Rect } from '../core/protection.ts';

export const modelSize = 320;

export function modelContentSize(width: number, height: number): [number, number] {
  const scale = modelSize / Math.max(width, height);
  return [width * scale, height * scale];
}

function overlap(a: Rect, b: Rect): number {
  const intersection = intersect(a, b);
  if (!intersection) return 0;
  const area = intersection.width * intersection.height;
  return area / (a.width * a.height + b.width * b.height - area);
}

export function unpackDetections(data: Float32Array, dims: readonly number[], width: number, height: number): Detection[] {
  const channels = labels.length + 4;
  if (dims.length !== 3 || dims[0] !== 1 || dims[1] !== channels || dims[2] * channels !== data.length) {
    throw new Error('Unexpected NudeNet output shape');
  }
  const columns = dims[2];
  const [contentWidth, contentHeight] = modelContentSize(width, height);
  const limit = { x: 0, y: 0, width: 1, height: 1 };
  const candidates: Detection[] = [];
  for (let i = 0; i < columns; i++) {
    let classIndex = 0;
    let score = 0;
    for (let j = 0; j < labels.length; j++) {
      const value = data[(j + 4) * columns + i];
      if (value > score) { classIndex = j; score = value; }
    }
    if (score < minimumScore || score > 1) continue;
    const boxWidth = data[2 * columns + i];
    const boxHeight = data[3 * columns + i];
    const box = intersect(limit, {
      x: (data[i] - boxWidth / 2) / contentWidth,
      y: (data[columns + i] - boxHeight / 2) / contentHeight,
      width: boxWidth / contentWidth,
      height: boxHeight / contentHeight,
    });
    if (box) candidates.push({ ...box, label: labels[classIndex], score });
  }
  const selected: Detection[] = [];
  for (const candidate of candidates.sort((a, b) => b.score - a.score).slice(0, 300)) {
    if (!selected.some((entry) => entry.label === candidate.label && overlap(entry, candidate) > .45)) {
      selected.push(candidate);
    }
  }
  return selected;
}
