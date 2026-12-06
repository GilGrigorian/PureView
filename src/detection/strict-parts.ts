import { allBodyBits, bodyBits, type Category, type CoverageRegion, type Rect } from '../core/protection.ts';
import { type Joint, type Point, type poseLayout, type segmentEvidence, segmentSize } from './parts.ts';

const side = 32;
const cells = side * side;
const tile = segmentSize / side;
const sufficientSkin = 4;
const upper = bodyBits(['shoulders', 'arms', 'chest', 'armpits', 'abdomen']);
const lower = bodyBits(['thighs', 'knees', 'lowerLegs', 'buttocks', 'feet']);

type Zone = { a: Point; b: Point; radius: number; bits: number };
export type PoseWindow = Rect & { rotate: boolean };
type Layout = ReturnType<typeof poseLayout>;
type Evidence = ReturnType<typeof segmentEvidence>;

function midpoint(a: Point, b: Point, factor: number): Point {
  return { x: a.x + (b.x - a.x) * factor, y: a.y + (b.y - a.y) * factor };
}

function zonesFor(subject: Joint[]) {
  if (subject.slice(5).filter(({ score }) => score >= .32).length < 3) return [];
  const zones: Zone[] = [];
  function add(categories: Category[], a: Joint, b: Joint, start: number, end: number, radius: number) {
    if (Math.min(a.score, b.score) < .20 || Math.max(a.score, b.score) < .34) return;
    const length = Math.hypot(a.x - b.x, a.y - b.y);
    if (length < .01) return;
    zones.push({ a: midpoint(a, b, start), b: midpoint(a, b, end), radius: Math.max(.013, length * radius), bits: bodyBits(categories) });
  }
  for (let offset = 0; offset <= 1; offset++) {
    const [shoulder, elbow, wrist, hip, knee, ankle] = [5, 7, 9, 11, 13, 15].map((index) => subject[index + offset]);
    add(['shoulders'], shoulder, elbow, -.10, .23, .38);
    add(['arms'], shoulder, elbow, .19, 1.08, .33);
    add(['arms'], elbow, wrist, -.08, 1.04, .30);
    add(['thighs'], hip, knee, -.04, .87, .37);
    add(['knees'], hip, knee, .80, 1.12, .25);
    add(['knees'], knee, ankle, -.15, .20, .24);
    add(['lowerLegs'], knee, ankle, .15, 1.03, .32);
    add(['chest', 'armpits'], shoulder, hip, .10, .48, .30);
    add(['abdomen'], shoulder, hip, .48, .86, .31);
  }
  return zones;
}

function categoriesAt(x: number, y: number, zones: Zone[]): number {
  let best = 1;
  let bits = 0;
  for (const { a, b, radius, bits: categories } of zones) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy)));
    const distance = ((x - a.x - t * dx) ** 2 + (y - a.y - t * dy) ** 2) / radius ** 2;
    if (distance > 1 || distance > best + .12) continue;
    bits = distance + .12 < best ? categories : bits | categories;
    best = Math.min(distance, best);
  }
  return bits;
}

function neighbors(index: number) {
  const x = index % side;
  return [x ? index - 1 : -1, x + 1 < side ? index + 1 : -1, index - side, index + side];
}

export function strictEvidence(evidence: Evidence) {
  const strong = new Uint8Array(cells);
  const soft = new Uint8Array(cells);
  const clothes = new Uint8Array(cells);
  const head = new Uint8Array(cells);
  for (let y = 0; y < segmentSize; y++) {
    for (let x = 0; x < segmentSize; x++) {
      const pixel = y * segmentSize + x;
      const label = evidence.labels[pixel];
      const confidence = evidence.confidence[pixel];
      const index = Math.floor(y / tile) * side + Math.floor(x / tile);
      if (label === 2) {
        if (confidence >= .55) strong[index]++;
        if (confidence >= .32) soft[index]++;
      } else if (label === 4 && confidence >= .53) clothes[index]++;
      else if ((label === 1 || label === 3) && confidence >= .50) head[index]++;
    }
  }
  const skin = Uint8Array.from(strong, (count, index) => Number(count >= sufficientSkin
    || (soft[index] >= 9 && neighbors(index).some((n) => strong[n] >= sufficientSkin))));
  const foreground = Uint8Array.from(skin, (selected, i) => Number(!!selected || clothes[i] >= 10));
  const groups: number[][] = [];
  const visited = new Uint8Array(cells);
  for (let index = 0; index < cells; index++) {
    if (!foreground[index] || visited[index]) continue;
    const group = [index];
    visited[index] = 1;
    for (let j = 0; j < group.length; j++) {
      for (const neighbor of neighbors(group[j])) {
        if (!foreground[neighbor] || visited[neighbor]) continue;
        visited[neighbor] = 1;
        group.push(neighbor);
      }
    }
    groups.push(group);
  }
  return { strong, skin, head, clothes, foreground, groups };
}

function windowFor(group: number[], layout: Layout): PoseWindow | undefined {
  const xs = group.map((i) => i % side);
  const ys = group.map((i) => Math.floor(i / side));
  const left = Math.min(...xs) / side;
  const top = Math.min(...ys) / side;
  const right = (Math.max(...xs) + 1) / side;
  const bottom = (Math.max(...ys) + 1) / side;
  const pad = Math.max(right - left, bottom - top) * .17;
  const x = Math.max(0, left - pad);
  const y = Math.max(0, top - pad);
  const width = Math.min(1, right + pad) - x;
  const height = Math.min(1, bottom + pad) - y;
  const rotate = width * layout.x > 1.30 * height * layout.y;
  if (width * height < .035 || (!rotate && Math.max(width, height) > .91)) return;
  return { x, y, width, height, rotate };
}

export function mapPoseWindow(joints: Joint[], window: PoseWindow, crop: Layout, original: Layout): Joint[] {
  return joints.map(({ x, y, score }) => {
    const u = x / crop.x;
    const v = y / crop.y;
    return { x: (window.x + window.width * (window.rotate ? v : u)) * original.x,
      y: (window.y + window.height * (window.rotate ? 1 - u : v)) * original.y, score };
  });
}

export function strictParts(evidence: ReturnType<typeof strictEvidence>, layout: Layout, subjects: Joint[][]) {
  const { strong, skin, head, clothes, groups, foreground } = evidence;
  const zones = subjects.flatMap(zonesFor);
  const bits = new Uint16Array(cells);
  const person = new Uint8Array(cells);
  let unmatched = 0;
  let incomplete = false;
  let rescue: PoseWindow | undefined;
  let priority = 0;
  for (const group of groups) {
    const exposed = group.filter((i) => skin[i] && head[i] < 16);
    if (exposed.length < 2 || !exposed.some((i) => strong[i] >= sufficientSkin)) continue;
    const unlocated: number[] = [];
    for (const index of exposed) {
      const x = ((index % side) + .5) / side * layout.x;
      const y = (Math.floor(index / side) + .5) / side * layout.y;
      const category = categoriesAt(x, y, zones);
      if (category) bits[index] = category;
      else unlocated.push(index);
    }
    unmatched += unlocated.length;
    const located = exposed.length - unlocated.length;
    const missing = new Set(unlocated);
    for (const i of unlocated) {
      // A nearby pose match can narrow which categories are plausible for a small edge gap.
      let support = 0;
      for (const n of neighbors(i)) if (skin[n] && bits[n] && !missing.has(n)) support |= bits[n];
      const family = support && !(support & ~upper) ? upper : support && !(support & ~lower) ? lower : allBodyBits;
      bits[i] = family;
    }
    const weak = unlocated.length >= 5 && unlocated.length >= exposed.length * .30;
    if (!weak) continue;
    const candidate = windowFor(group, layout);
    if (candidate && unlocated.length > priority && located < exposed.length * .55) {
      priority = unlocated.length;
      rescue = candidate;
    }
    const hasContext = located > 0 || group.some((i) => clothes[i] >= 10 || head[i] >= 12);
    if (!hasContext) { incomplete = true; continue; }
    // Expand into adjacent connected body foreground, excluding independently detected head areas.
    let expansion = unlocated;
    for (let step = 0; step < 2; step++) {
      const more: number[] = [];
      for (const index of expansion) {
        for (const near of neighbors(index)) {
          if (!foreground[near] || head[near] >= 12 || bits[near]) continue;
          bits[near] = allBodyBits;
          person[near] = 1;
          more.push(near);
        }
      }
      expansion = more;
    }
  }

  const regions: CoverageRegion[] = [];
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side;) {
      const i = y * side + x;
      if (!bits[i]) { x++; continue; }
      let end = x + 1;
      while (end < side && bits[y * side + end] === bits[i] && person[y * side + end] === person[i]) end++;
      regions.push({ x: x / side, y: y / side, width: (end - x) / side, height: 1 / side, candidates: bits[i], person: !!person[i] });
      x = end;
    }
  }
  return { regions, rescue, unmatched, incomplete };
}
