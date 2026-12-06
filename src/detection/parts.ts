import { limbCategories, type LimbCategory, type PartCategory, type PartRegion, type Parts } from '../core/protection.ts';

export const segmentSize = 256;
export const poseSize = 256;
const grid = 32;
const cellSize = segmentSize / grid;
const parts: PartCategory[] = ['hair', ...limbCategories];

export type Point = { x: number; y: number };
export type Joint = Point & { score: number };
type Zone = { kind: LimbCategory; a: Point; b: Point; radius: number };

export function poseLayout(width: number, height: number) {
  const size = Math.max(width, height);
  const x = width / size;
  const y = height / size;
  return { x, y, width: Math.ceil(x * poseSize / 32) * 32, height: Math.ceil(y * poseSize / 32) * 32 };
}

export function jointsFromOutput(data: Float32Array, layout: ReturnType<typeof poseLayout>, minimum = .28): Joint[][] {
  if (data.length !== 6 * 56 || !data.every(Number.isFinite)) throw new Error('Unexpected MoveNet output');
  const subjects: Joint[][] = [];
  for (let row = 0; row < 6; row++) {
    const offset = row * 56;
    if (data[offset + 55] < minimum) continue;
    subjects.push(Array.from({ length: 17 }, (_, i) => ({
      x: data[offset + 3 * i + 1] * layout.width / poseSize,
      y: data[offset + 3 * i] * layout.height / poseSize,
      score: data[offset + 3 * i + 2],
    })));
  }
  return subjects;
}

const lerp = (a: Point, b: Point, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

function zonesFor(subject: Joint[]): Zone[] {
  const zones: Zone[] = [];
  function add(kind: LimbCategory, from: number, to: number, portion: [number, number], width: number) {
    const a = subject[from];
    const b = subject[to];
    if (Math.min(a.score, b.score) < .30) return;
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    if (distance < .014) return;
    zones.push({ kind, a: lerp(a, b, portion[0]), b: lerp(a, b, portion[1]), radius: Math.max(.009, distance * width) });
  }
  for (const side of [0, 1]) {
    add('shoulders', 5 + side, 7 + side, [0, .16], .29);
    add('arms', 5 + side, 7 + side, [.24, 1], .23);
    add('arms', 7 + side, 9 + side, [0, .95], .24);
    add('thighs', 11 + side, 13 + side, [.03, .80], .27);
    add('knees', 11 + side, 13 + side, [.90, 1], .20);
    add('knees', 13 + side, 15 + side, [0, .08], .17);
    add('lowerLegs', 13 + side, 15 + side, [.17, 1], .21);
  }
  return zones;
}

function closestZone(x: number, y: number, zones: Zone[]): LimbCategory | undefined {
  let closest: LimbCategory | undefined;
  let best = 1;
  for (const { a, b, radius, kind } of zones) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy)));
    const distance = ((x - a.x - t * dx) ** 2 + (y - a.y - t * dy) ** 2) / radius ** 2;
    if (distance < best) { best = distance; closest = kind; }
  }
  return closest;
}

function qualifyHair(labels: Uint8Array, confidence: Float32Array) {
  const tiles = 16;
  const tileSize = segmentSize / tiles;
  const faces = new Uint16Array(tiles * tiles);
  const tile = (index: number) => [Math.floor(index % segmentSize / tileSize), Math.floor(index / segmentSize / tileSize)];
  for (let i = 0; i < labels.length; i++) {
    if (labels[i] !== 3 || confidence[i] < .62) continue;
    const [x, y] = tile(i);
    faces[y * tiles + x]++;
  }
  const nearFace = new Uint8Array(faces.length);
  for (let y = 0; y < tiles; y++) {
    for (let x = 0; x < tiles; x++) {
      if (faces[y * tiles + x] < 10) continue;
      for (let ny = Math.max(0, y - 2); ny <= Math.min(tiles - 1, y + 2); ny++) {
        for (let nx = Math.max(0, x - 2); nx <= Math.min(tiles - 1, x + 2); nx++) nearFace[ny * tiles + nx] = 1;
      }
    }
  }

  const visited = new Uint8Array(labels.length);
  for (let seed = 0; seed < labels.length; seed++) {
    if (labels[seed] !== 1 || visited[seed]) continue;
    if (confidence[seed] < .28) { labels[seed] = 0; confidence[seed] = 0; continue; }
    const group = [seed];
    visited[seed] = 1;
    let strong = 0;
    let adjacentToFace = false;
    for (let i = 0; i < group.length; i++) {
      const index = group[i];
      if (confidence[index] >= .76) strong++;
      const [tx, ty] = tile(index);
      adjacentToFace ||= nearFace[ty * tiles + tx] === 1;
      const x = index % segmentSize;
      const neighbors = [index - segmentSize, index + segmentSize, x ? index - 1 : -1,
        x < segmentSize - 1 ? index + 1 : -1];
      for (const n of neighbors) {
        if (labels[n] !== 1 || visited[n] || confidence[n] < .28) continue;
        visited[n] = 1;
        group.push(n);
      }
    }
    // A visible face can support weaker hair evidence. Strong groups also cover back-of-head views.
    if (group.length >= 24 && (adjacentToFace || strong >= 22)) continue;
    for (const index of group) { labels[index] = 0; confidence[index] = 0; }
  }
}

export function segmentEvidence(data: Float32Array, includeClothes = false): { labels: Uint8Array; confidence: Float32Array; skinPixels: number } {
  const pixels = segmentSize * segmentSize;
  if (data.length !== pixels * 6) throw new Error('Unexpected MediaPipe output');
  const labels = new Uint8Array(pixels);
  const confidence = new Float32Array(pixels);
  let skinPixels = 0;
  for (let i = 0; i < pixels; i++) {
    const offset = i * 6;
    let best = 0;
    for (let c = 1; c < 6; c++) if (data[offset + c] > data[offset + best]) best = c;
    if (best !== 1 && best !== 2 && best !== 3 && !(includeClothes && best === 4)) continue;
    let sum = 0;
    for (let c = 0; c < 6; c++) sum += Math.exp(data[offset + c] - data[offset + best]);
    if (!Number.isFinite(sum)) throw new Error('Invalid MediaPipe scores');
    labels[i] = best;
    confidence[i] = 1 / sum;
    if (best === 2 && confidence[i] >= .32) skinPixels++;
  }
  qualifyHair(labels, confidence);
  return { labels, confidence, skinPixels };
}

export const minimumSkinEvidence = 96;

export function partRegions(evidence: ReturnType<typeof segmentEvidence>, level: 1 | 2,
  layout: ReturnType<typeof poseLayout>, subjects: Joint[][]): Parts {
  const zones = subjects.flatMap(zonesFor);
  const cells = grid * grid;
  const counts = new Uint8Array(cells * parts.length);
  const scores = new Float32Array(counts.length);
  let matched = 0;
  for (let y = 0; y < segmentSize; y++) {
    for (let x = 0; x < segmentSize; x++) {
      const pixel = y * segmentSize + x;
      const score = evidence.confidence[pixel];
      if (score < .18 || (evidence.labels[pixel] !== 1 && evidence.labels[pixel] !== 2)) continue;
      let part = 0;
      if (evidence.labels[pixel] === 2) {
        if (!zones.length) continue;
        const limb = closestZone((x + .5) * layout.x / segmentSize, (y + .5) * layout.y / segmentSize, zones);
        if (!limb) continue;
        if (score >= .32) matched++;
        part = parts.indexOf(limb);
      }
      const cell = part * cells + Math.floor(y / cellSize) * grid + Math.floor(x / cellSize);
      counts[cell]++;
      scores[cell] += score;
    }
  }
  const regions: PartRegion[] = [];
  for (let part = 0; part < parts.length; part++) {
    let open = new Map<string, PartRegion>();
    for (let y = 0; y < grid; y++) {
      const next = new Map<string, PartRegion>();
      const start = part * cells + y * grid;
      const scoreAt = (x: number) => counts[start + x] >= 5 ? Math.round(scores[start + x] / counts[start + x] * 20) / 20 : 0;
      for (let x = 0; x < grid;) {
        const score = scoreAt(x);
        if (!score) { x++; continue; }
        let end = x + 1;
        while (end < grid && scoreAt(end) === score) end++;
        const key = `${x}/${end}/${score}`;
        const prior = open.get(key);
        const piece = prior ?? { category: parts[part], score, x: x / grid, y: y / grid, width: (end - x) / grid, height: 0 };
        piece.height += 1 / grid;
        if (!prior) regions.push(piece);
        next.set(key, piece);
        x = end;
      }
      open = next;
    }
  }
  const meaningfulSkin = evidence.skinPixels >= minimumSkinEvidence;
  const uncertain = level === 2 && meaningfulSkin && (!zones.length || (evidence.skinPixels >= 4 * minimumSkinEvidence && matched < evidence.skinPixels * .10));
  return { level, regions, ...(uncertain ? { uncertainFrom: 2 } : {}) };
}
