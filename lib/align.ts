export type Point = { x: number; y: number };

export const ALIGN_SIZE = 112;

/**
 * Where the five landmarks should land on a 112×112 face.
 * Order: image-left eye, image-right eye, nose, image-left mouth, image-right mouth.
 * This is the template EdgeFace was trained with.
 */
export const ALIGN_TEMPLATE: Point[] = [
  { x: 38.2946, y: 51.6963 },
  { x: 73.5318, y: 51.5014 },
  { x: 56.0252, y: 71.7366 },
  { x: 41.5493, y: 92.3655 },
  { x: 70.7299, y: 92.2041 },
];

export type CanvasTransform = {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
};

/** Similarity transform that maps source landmarks onto the template. */
export function similarityTransform(source: Point[], target: Point[]): CanvasTransform | null {
  const count = source.length;
  if (count < 2 || count !== target.length) return null;

  let sourceX = 0;
  let sourceY = 0;
  let targetX = 0;
  let targetY = 0;
  for (let i = 0; i < count; i++) {
    const from = source[i];
    const to = target[i];
    if (!finitePoint(from) || !finitePoint(to)) return null;
    sourceX += from.x;
    sourceY += from.y;
    targetX += to.x;
    targetY += to.y;
  }
  sourceX /= count;
  sourceY /= count;
  targetX /= count;
  targetY /= count;

  let spread = 0;
  let real = 0;
  let imag = 0;
  for (let i = 0; i < count; i++) {
    const from = source[i];
    const to = target[i];
    const sx = from.x - sourceX;
    const sy = from.y - sourceY;
    const dx = to.x - targetX;
    const dy = to.y - targetY;
    spread += sx * sx + sy * sy;
    real += sx * dx + sy * dy;
    imag += sx * dy - sy * dx;
  }
  if (spread === 0) return null;

  const scaleCos = real / spread;
  const scaleSin = imag / spread;
  return {
    a: scaleCos,
    b: scaleSin,
    c: -scaleSin,
    d: scaleCos,
    e: targetX - (scaleCos * sourceX - scaleSin * sourceY),
    f: targetY - (scaleSin * sourceX + scaleCos * sourceY),
  };
}

/**
 * Five landmarks from face-api's 68-point set.
 * Indices follow the image: the eye on the left of the picture comes first.
 */
export function fivePoints(positions: Point[]): Point[] | null {
  if (positions.length < 68) return null;
  const leftEye = center(positions.slice(36, 42));
  const rightEye = center(positions.slice(42, 48));
  const nose = positions[30];
  const mouthLeft = positions[48];
  const mouthRight = positions[54];
  if (!leftEye || !rightEye || !nose || !mouthLeft || !mouthRight) return null;
  if (![leftEye, rightEye, nose, mouthLeft, mouthRight].every(finitePoint)) return null;
  return [leftEye, rightEye, nose, mouthLeft, mouthRight];
}

function center(points: Point[]): Point | null {
  if (points.length === 0) return null;
  let x = 0;
  let y = 0;
  for (const point of points) {
    if (!finitePoint(point)) return null;
    x += point.x;
    y += point.y;
  }
  return { x: x / points.length, y: y / points.length };
}

function finitePoint(point: Point | undefined): point is Point {
  return !!point && Number.isFinite(point.x) && Number.isFinite(point.y);
}
