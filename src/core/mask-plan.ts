import { mergeRegions } from './geometry.ts';
import { bodyBits, partLevel, selectRegions, type Analysis, type Modesty, type Rect } from './protection.ts';

const renderLimit = 128;

function rasterize(regions: Rect[], side: number, padding: number): Uint8Array {
  const mask = new Uint8Array(side * side);
  for (const { x, y, width, height } of regions) {
    const dx = width * padding / 100;
    const dy = height * padding / 100;
    // Float noise at an exact grid edge should not add a second tile.
    const left = Math.max(0, Math.floor((x - dx) * side + 1e-7));
    const right = Math.min(side, Math.ceil((x + width + dx) * side - 1e-7));
    const top = Math.max(0, Math.floor((y - dy) * side + 1e-7));
    const bottom = Math.min(side, Math.ceil((y + height + dy) * side - 1e-7));
    for (let row = top; row < bottom; row++) mask.fill(1, row * side + left, row * side + right);
  }
  return mask;
}

function closeGaps(source: Uint8Array, side: number): Uint8Array {
  const mask = source.slice();
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const at = y * side + x;
      if ((x > 0 && x < side - 1 && source[at - 1] && source[at + 1])
        || (source[at - side] && source[at + side])) mask[at] = 1;
      if (y === side - 1 || x === side - 1) continue;
      if (source[at] && source[at + side + 1] && !source[at + 1] && !source[at + side]) {
        mask[at + 1] = mask[at + side] = 1;
      }
      if (source[at + 1] && source[at + side] && !source[at] && !source[at + side + 1]) {
        mask[at] = mask[at + side + 1] = 1;
      }
    }
  }
  return mask;
}

function runs(mask: Uint8Array, side: number): Rect[] {
  const result: Rect[] = [];
  let previous = new Map<number, Rect>();
  for (let y = 0; y < side; y++) {
    const current = new Map<number, Rect>();
    const row = y * side;
    for (let x = 0; x < side;) {
      if (!mask[row + x]) { x++; continue; }
      let end = x + 1;
      while (end < side && mask[row + end]) end++;
      const key = x * (side + 1) + end;
      const existing = previous.get(key);
      const rect = existing ?? { x: x / side, y: y / side, width: (end - x) / side, height: 0 };
      rect.height += 1 / side;
      if (!existing) result.push(rect);
      current.set(key, rect);
      x = end;
    }
    previous = current;
  }
  return result;
}

export function composeStrictMask(regions: Rect[], padding: number): Rect[] {
  if (!regions.length) return [];
  let result = runs(closeGaps(rasterize(regions, 64, padding), 64), 64);
  // Coarsen the same union when a highly fragmented image would otherwise exceed the render budget.
  for (const side of [32, 16]) {
    if (result.length <= renderLimit) break;
    result = runs(rasterize(result, side, 0), side);
  }
  return result;
}

export function maskPlan(analysis: Analysis, modesty: Modesty) {
  const level = partLevel(modesty);
  const base = selectRegions(analysis, modesty);
  const parts = analysis.parts;
  let uncertain = parts?.uncertainFrom !== undefined && level >= parts.uncertainFrom;
  let full = uncertain && modesty.concealFailures;
  const extra: Rect[] = [];
  if (level === 3 && parts?.coverage) {
    const selected = bodyBits(modesty.categories);
    uncertain = !!parts.coverageIncomplete;
    for (const region of parts.coverage) {
      const match = region.candidates & selected;
      if (match === region.candidates) extra.push(region);
      else if (match && !region.person) uncertain = true;
    }
    full = (uncertain && modesty.fullOnUncertain);
  }
  const regions = modesty.strictCoverage ? composeStrictMask([...base, ...extra], modesty.padding) : mergeRegions(base);
  full ||= (regions.length > 0 && modesty.fullImage) || regions.length > renderLimit;
  return { regions, full, padding: modesty.strictCoverage ? 0 : modesty.padding };
}
