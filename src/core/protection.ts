export const labels = [
  'FEMALE_GENITALIA_COVERED', 'FACE_FEMALE', 'BUTTOCKS_EXPOSED',
  'FEMALE_BREAST_EXPOSED', 'FEMALE_GENITALIA_EXPOSED', 'MALE_BREAST_EXPOSED',
  'ANUS_EXPOSED', 'FEET_EXPOSED', 'BELLY_COVERED', 'FEET_COVERED',
  'ARMPITS_COVERED', 'ARMPITS_EXPOSED', 'FACE_MALE', 'BELLY_EXPOSED',
  'MALE_GENITALIA_EXPOSED', 'ANUS_COVERED', 'FEMALE_BREAST_COVERED', 'BUTTOCKS_COVERED',
] as const;

export type Label = typeof labels[number];
export type Preset = 'basic' | 'religious' | 'strict' | 'custom';
export type Rect = { x: number; y: number; width: number; height: number };
export type Detection = Rect & { label: Label; score: number };
export const categoryGroups = {
  head: ['hair', 'face', 'neck'],
  upper: ['chest', 'cleavage', 'shoulders', 'arms', 'armpits', 'abdomen'],
  lower: ['buttocks', 'thighs', 'knees', 'lowerLegs', 'feet'],
  clothing: ['nudity', 'swimwear', 'underwear', 'tightClothing', 'sexualContent', 'coveredIntimate'],
} as const;

export const labelCategories: Partial<Record<Label, Category>> = {
  FACE_FEMALE: 'face', FACE_MALE: 'face', FEMALE_BREAST_EXPOSED: 'chest', MALE_BREAST_EXPOSED: 'chest',
  ARMPITS_EXPOSED: 'armpits', BELLY_EXPOSED: 'abdomen', BUTTOCKS_EXPOSED: 'buttocks', FEET_EXPOSED: 'feet',
  FEMALE_GENITALIA_EXPOSED: 'nudity', MALE_GENITALIA_EXPOSED: 'nudity', ANUS_EXPOSED: 'nudity',
  FEMALE_GENITALIA_COVERED: 'coveredIntimate', FEMALE_BREAST_COVERED: 'coveredIntimate',
  BUTTOCKS_COVERED: 'coveredIntimate', ANUS_COVERED: 'coveredIntimate',
};

export type Category = typeof categoryGroups[keyof typeof categoryGroups][number];
export const limbCategories = ['shoulders', 'arms', 'thighs', 'knees', 'lowerLegs'] as const;
export const bodyCategories = [...limbCategories, 'chest', 'armpits', 'abdomen', 'buttocks', 'feet'] as const;
export type LimbCategory = typeof limbCategories[number];
export type PartCategory = 'hair' | LimbCategory;
export const supportedCategories = new Set<Category>([...Object.values(labelCategories), 'hair', ...limbCategories]);
export type PartLevel = 0 | 1 | 2 | 3;
export type PartRegion = Rect & { category: PartCategory; score: number };
export type CoverageRegion = Rect & { candidates: number; person: boolean };
export type Parts = { level: PartLevel; regions: PartRegion[]; coverage?: CoverageRegion[]; coverageIncomplete?: boolean; uncertainFrom?: 1 | 2 | 3; transient?: boolean };
export type Analysis = { width: number; height: number; detections: Detection[]; parts?: Parts };
export type Audience = 'everyone' | 'women' | 'men';
export type Modesty = {
  categories: Category[]; audience: Audience; sensitivity: number; padding: number;
  concealFailures: boolean; fullImage: boolean; strictCoverage: boolean; fullOnUncertain: boolean;
};

const basic: Category[] = ['chest', 'buttocks', 'nudity'];
const religious: Category[] = [...basic, 'armpits', 'abdomen', 'coveredIntimate', 'hair', 'shoulders', 'arms', 'thighs', 'knees', 'lowerLegs'];

export const presets: Record<Exclude<Preset, 'custom'>, Modesty> = {
  basic: { categories: basic, audience: 'everyone', sensitivity: 33, padding: 8, concealFailures: false, fullImage: false, strictCoverage: false, fullOnUncertain: false },
  religious: { categories: religious, audience: 'everyone', sensitivity: 50, padding: 12, concealFailures: false, fullImage: false, strictCoverage: false, fullOnUncertain: false },
  strict: { categories: [...religious, 'face', 'feet'], audience: 'everyone', sensitivity: 72, padding: 18, concealFailures: true, fullImage: false, strictCoverage: true, fullOnUncertain: false },
};

export const minimumScore = .15;

export function partLevel(modesty: Modesty): PartLevel {
  if (modesty.categories.some((category) => limbCategories.some((limb) => limb === category))) return modesty.strictCoverage ? 3 : 2;
  return modesty.categories.includes('hair') ? 1 : 0;
}

export function bodyBits(categories: readonly Category[]): number {
  return bodyCategories.reduce((bits, category, index) => categories.includes(category) ? bits | (1 << index) : bits, 0);
}

export const allBodyBits = bodyBits(bodyCategories);

function labeledAudience({ label, score }: Detection, minimum = .85): Audience {
  if (score < minimum) return 'everyone';
  if (label.startsWith('FEMALE_') || label === 'FACE_FEMALE') return 'women';
  if (label.startsWith('MALE_') || label === 'FACE_MALE') return 'men';
  return 'everyone';
}

function matchesAudience(box: Detection, all: Detection[], requested: Audience): boolean {
  const audience = labeledAudience(box);
  if (requested === 'everyone' || audience === 'everyone' || requested === audience) return true;
  // A contradictory label in the same area makes the model's inference ambiguous.
  return all.some((other) => labeledAudience(other, .40) === requested
    && other.x < box.x + box.width && other.x + other.width > box.x
    && other.y < box.y + box.height && other.y + other.height > box.y);
}

export function selectRegions(analysis: Analysis, modesty: Modesty): Rect[] {
  const { categories, audience, sensitivity } = modesty;
  const threshold = Math.max(minimumScore, .70 - sensitivity * .0054);
  const boxes = analysis.detections.filter((box) => {
    const category = labelCategories[box.label];
    return category && categories.includes(category) && box.score >= threshold && matchesAudience(box, analysis.detections, audience);
  });
  const parts = analysis.parts?.regions.filter((part) => categories.includes(part.category)
    && part.score >= .63 - sensitivity * .0045) ?? [];
  return [...boxes, ...parts];
}

export function failureDisposition(modesty: Modesty): 'blocked' | 'clear' {
  return modesty.concealFailures ? 'blocked' : 'clear';
}
