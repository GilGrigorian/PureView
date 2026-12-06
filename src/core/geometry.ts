import type { Rect } from './protection.ts';

export function intersect(a: Rect, b: Rect): Rect | undefined {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : undefined;
}

export function mergeRegions(regions: Rect[]): Rect[] {
  const merged: Rect[] = [];
  for (const item of regions) {
    let box = item;
    for (let index = merged.length - 1; index >= 0; index--) {
      const other = merged[index];
      const intersection = intersect(box, other);
      if (!intersection) continue;
      const x = Math.min(box.x, other.x);
      const y = Math.min(box.y, other.y);
      const width = Math.max(box.x + box.width, other.x + other.width) - x;
      const height = Math.max(box.y + box.height, other.y + other.height) - y;
      const covered = box.width * box.height + other.width * other.height - intersection.width * intersection.height;
      if (width * height > covered * 1.15) continue;
      merged.splice(index, 1);
      box = { x, y, width, height };
    }
    merged.push(box);
  }
  return merged;
}

export function fitSize(width: number, height: number, area: Rect, fit: string): [number, number] {
  if (fit === 'fill') return [area.width, area.height];
  const contain = Math.min(area.width / width, area.height / height);
  const scale = fit === 'cover' ? Math.max(area.width / width, area.height / height)
    : fit === 'contain' ? contain : fit === 'scale-down' ? Math.min(1, contain) : 1;
  return [width * scale, height * scale];
}

export function cssLength(value: string, free: number): number | undefined {
  if (value === '0') return 0;
  if (/^[+-]?[\d.]+px$/.test(value)) return parseFloat(value);
  if (/^[+-]?[\d.]+%$/.test(value)) return parseFloat(value) * free / 100;
  const calc = /^calc\(([+-]?[\d.]+%) ([+-]) ([\d.]+px)\)$/.exec(value);
  if (calc) return parseFloat(calc[1]) * free / 100 + (calc[2] === '-' ? -1 : 1) * parseFloat(calc[3]);
}

export function positionOffset(position: string, freeX: number, freeY: number): [number, number] | undefined {
  const tokens = position.match(/calc\([^)]*\)|[^\s]+/g) ?? [];
  const values: [number | undefined, number | undefined] = [undefined, undefined];
  const free = [freeX, freeY];
  const unset = () => values[0] === undefined ? 0 : 1;
  // Edge offsets occur in three/four-value syntax. Computed styles also express them as calc().
  if (tokens.length === 2 && (['top', 'bottom'].includes(tokens[0]) || ['left', 'right'].includes(tokens[1]))) {
    tokens.reverse();
  }
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const axis = token === 'left' || token === 'right' ? 0 : token === 'top' || token === 'bottom' ? 1 : unset();
    if (values[axis] !== undefined) return;
    if (token === 'center') values[axis] = free[axis] / 2;
    else if (/^(left|right|top|bottom)$/.test(token)) {
      const offset = tokens.length > 2 ? cssLength(tokens[i + 1] ?? '', free[axis]) : undefined;
      if (offset !== undefined) i++;
      values[axis] = token === 'right' || token === 'bottom' ? free[axis] - (offset ?? 0) : offset ?? 0;
    } else {
      const length = cssLength(token, free[axis]);
      if (length === undefined) return;
      values[axis] = length;
    }
  }
  return [values[0] ?? freeX / 2, values[1] ?? freeY / 2];
}

export function positioned(area: Rect, size: [number, number], position: string): Rect | undefined {
  const [width, height] = size;
  const offset = positionOffset(position, area.width - width, area.height - height);
  if (offset && width > 0 && height > 0) return { x: area.x + offset[0], y: area.y + offset[1], width, height };
}

export function projectRegions(regions: Rect[], drawn: Rect, clip: Rect, padding: number, dpr: number): Rect[] {
  return regions.flatMap((region) => {
    const x = drawn.x + (region.x - region.width * padding / 100) * drawn.width;
    const y = drawn.y + (region.y - region.height * padding / 100) * drawn.height;
    const right = x + region.width * (1 + padding / 50) * drawn.width;
    const bottom = y + region.height * (1 + padding / 50) * drawn.height;
    const leftPixel = Math.floor(x * dpr - 1) / dpr;
    const topPixel = Math.floor(y * dpr - 1) / dpr;
    const box = intersect({
      x: leftPixel, y: topPixel,
      width: Math.ceil(right * dpr + 1) / dpr - leftPixel,
      height: Math.ceil(bottom * dpr + 1) / dpr - topPixel,
    }, clip);
    return box ? [box] : [];
  });
}
