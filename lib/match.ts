/**
 * Compares two 256-number face descriptors from InsightFace.
 * The number is cosine similarity. 1 means the descriptors point the same way.
 *
 * On this model, two photos of one person can land around 0.25 to 0.41.
 * Different people landed around 0.12 to 0.16. The result is the percentage
 * shown on screen. 20% or more is successful.
 */

export const MATCH_PERCENT = 20;
export const DESCRIPTOR_LENGTH = 256;

export function faceSimilarity(left: number[], right: number[]): number | null {
  if (left.length !== DESCRIPTOR_LENGTH || left.length !== right.length) return null;
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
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
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  const denom = Math.sqrt(leftNorm) * Math.sqrt(rightNorm);
  if (!denom) return null;
  const similarity = dot / denom;
  if (!Number.isFinite(similarity)) return null;
  return Math.round(similarity * 1000) / 1000;
}

export function samePerson(similarity: number | null): boolean {
  if (similarity == null || !Number.isFinite(similarity)) return false;
  const shown = Math.round(Math.min(1, Math.max(0, similarity)) * 100);
  return shown >= MATCH_PERCENT;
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
