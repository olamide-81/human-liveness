/**
 * Compares two face descriptors from the Human faceres model.
 *
 * The number matches Human's `match.similarity`: euclidean distance, then
 * mapped onto 0–1 with that library's default scale. 1 means the descriptors
 * are the same.
 *
 * On this model, two photos of one person usually land around 0.35 to 0.6,
 * and two different people around 0.16 to 0.27. The line is 0.32, in the gap
 * between those.
 */

export const MATCH_MIN = 0.32;
export const DESCRIPTOR_LENGTH = 1024;

const ORDER = 2;
const MULTIPLIER = 25;
const DISTANCE_MIN = 0.2;
const DISTANCE_MAX = 0.8;

export function descriptorSimilarity(
  left: number[],
  right: number[],
): number | null {
  if (left.length < 64 || left.length !== right.length) return null;
  let sum = 0;
  for (let i = 0; i < left.length; i++) {
    const a = left[i];
    const b = right[i];
    if (
      typeof a !== "number" ||
      typeof b !== "number" ||
      !Number.isFinite(a) ||
      !Number.isFinite(b)
    ) {
      return null;
    }
    const diff = a - b;
    sum += diff * diff;
  }
  const dist = Math.round(100 * MULTIPLIER * sum) / 100;
  if (dist === 0) return 1;
  const root = ORDER === 2 ? Math.sqrt(dist) : dist ** (1 / ORDER);
  const norm = (1 - root / 100 - DISTANCE_MIN) / (DISTANCE_MAX - DISTANCE_MIN);
  return Math.round(100 * Math.max(Math.min(norm, 1), 0)) / 100;
}

export function samePerson(similarity: number | null): boolean {
  return similarity != null && similarity >= MATCH_MIN;
}

type Boxed = {
  boxRaw?: [number, number, number, number];
};

/** The portrait printed on an ID is the largest face. A smaller ghost image loses. */
export function largestFace<T extends Boxed>(faces: readonly T[]): T | null {
  let best: T | null = null;
  let bestArea = 0;
  for (const face of faces) {
    const box = face.boxRaw;
    if (!box) continue;
    const area = Math.max(0, box[2]) * Math.max(0, box[3]);
    if (area > bestArea) {
      best = face;
      bestArea = area;
    }
  }
  return best;
}
