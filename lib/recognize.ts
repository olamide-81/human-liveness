/**
 * Face comparison uses InsightFace. face-api finds the face. InsightFace
 * turns that crop into a 256-number descriptor. Cosine similarity decides
 * whether the two faces are the same person.
 */

type Box = { x: number; y: number; width: number; height: number };

type Detected = {
  score: number;
  box: Box;
};

type DetectOptions = { minConfidence?: number; maxResults?: number };

type Tensor = {
  data: () => Promise<ArrayLike<number>>;
};

type GraphModel = {
  execute: (input: Record<string, Tensor>) => Tensor | { embedding?: Tensor };
};

type FaceApi = {
  tf: {
    loadGraphModel: (url: string) => Promise<GraphModel>;
    browser: { fromPixels: (canvas: HTMLCanvasElement) => Tensor };
    image: { resizeBilinear: (image: Tensor, size: [number, number]) => Tensor };
    cast: (image: Tensor, dtype: string) => Tensor;
    div: (image: Tensor, value: number) => Tensor;
    expandDims: (image: Tensor, axis: number) => Tensor;
    dispose: (tensors: Tensor[]) => void;
  };
  nets: {
    ssdMobilenetv1: { loadFromUri: (uri: string) => Promise<void> };
  };
  SsdMobilenetv1Options: new (options?: DetectOptions) => DetectOptions;
  detectAllFaces: (
    input: HTMLCanvasElement,
    options?: DetectOptions,
  ) => Promise<Detected[]>;
};

export type IdFace =
  | { status: "ready"; embedding: number[]; portraitUrl: string }
  | { status: "no-face" | "unclear" };

/** A portrait this small on the uploaded photo is too far away to trust. */
const MIN_FACE_SIDE = 80;
/** Below this, the detector is guessing. */
const MIN_FACE_SCORE = 0.5;
/**
 * Variance of a Laplacian on the face. Clear portraits land well above this.
 * A soft or smeared photo falls under it.
 */
const MIN_SHARPNESS = 80;

const MODEL_PATH = "/models/faceapi";
const INSIGHT_PATH = "/models/insightface/insightface-mobilenet-emore.json";

let loading: Promise<FaceApi> | null = null;
let insightModel: GraphModel | null = null;

export function loadRecognizer(): Promise<FaceApi> {
  if (!loading) {
    loading = loadFaceApi()
      .then(async (api) => {
        await api.nets.ssdMobilenetv1.loadFromUri(MODEL_PATH);
        insightModel = await api.tf.loadGraphModel(INSIGHT_PATH);
        return api;
      })
      .catch((error: unknown) => {
        loading = null;
        throw error;
      });
  }
  return loading;
}

/**
 * The largest face in the picture, aligned and described.
 * Used for the live camera still, which is already a close portrait.
 */
export async function readFace(
  source: HTMLCanvasElement,
): Promise<{ embedding: number[]; portraitUrl: string } | null> {
  const api = await loadRecognizer();
  const found = await detect(api, source);
  const face = largest(found);
  if (!face) return null;
  const embedding = await embedBox(api, source, face.box);
  if (!embedding) return null;
  return { embedding, portraitUrl: previewUrl(cropRegion(source, face.box, 320)) };
}

/**
 * The portrait printed on an ID. The largest face wins, so a smaller ghost
 * image is ignored. A face that is too small, too uncertain, or too soft is
 * refused, and the person is asked for a clearer photo.
 */
export async function readIdFace(source: HTMLCanvasElement): Promise<IdFace> {
  const api = await loadRecognizer();
  const loose = new api.SsdMobilenetv1Options({ minConfidence: 0.2, maxResults: 6 });
  const found = await detect(api, source, loose);
  const face = largest(found);
  if (!face) return { status: "no-face" };

  const box = face.box;
  const side = Math.min(box.width, box.height);
  if (face.score < MIN_FACE_SCORE || side < MIN_FACE_SIDE) {
    return { status: "unclear" };
  }
  if (sharpness(facePatch(source, box)) < MIN_SHARPNESS) {
    return { status: "unclear" };
  }

  const embedding = await embedBox(api, source, box);
  if (!embedding) return { status: "unclear" };
  return { status: "ready", embedding, portraitUrl: previewUrl(cropRegion(source, box, 360)) };
}

async function detect(
  api: FaceApi,
  source: HTMLCanvasElement,
  options?: DetectOptions,
): Promise<Detected[]> {
  return api.detectAllFaces(source, options);
}

async function embedBox(api: FaceApi, source: HTMLCanvasElement, box: Box): Promise<number[] | null> {
  const model = insightModel;
  if (!model) return null;
  const patch = squareCrop(source, box);
  const tf = api.tf;
  const pixels = tf.browser.fromPixels(patch);
  const resized = tf.image.resizeBilinear(pixels, [112, 112]);
  const normed = tf.div(tf.cast(resized, "float32"), 255);
  const input = tf.expandDims(normed, 0);
  const output = model.execute({ input_1: input });
  const tensor = output && "embedding" in output && output.embedding ? output.embedding : (output as Tensor);
  const values = Array.from(await tensor.data());
  tf.dispose([pixels, resized, normed, input, tensor]);
  if (values.length !== 256) return null;
  for (const value of values) {
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
  }
  return values;
}

function largest(faces: Detected[]): Detected | null {
  let best: Detected | null = null;
  let bestArea = 0;
  for (const face of faces) {
    const area = Math.max(0, face.box.width) * Math.max(0, face.box.height);
    if (area > bestArea) {
      best = face;
      bestArea = area;
    }
  }
  return best;
}

function squareCrop(source: HTMLCanvasElement, box: Box): HTMLCanvasElement {
  const padX = box.width * 0.2;
  const padY = box.height * 0.3;
  const x = clamp(box.x - padX, 0, Math.max(0, source.width - 1));
  const y = clamp(box.y - padY, 0, Math.max(0, source.height - 1));
  const width = clamp(box.width + padX * 2, 1, source.width - x);
  const height = clamp(box.height + padY * 1.4, 1, source.height - y);
  const canvas = document.createElement("canvas");
  canvas.width = 112;
  canvas.height = 112;
  canvas.getContext("2d")?.drawImage(source, x, y, width, height, 0, 0, 112, 112);
  return canvas;
}

function cropRegion(source: HTMLCanvasElement, box: Box, minSide: number): HTMLCanvasElement {
  const padX = box.width * 0.35;
  const padY = box.height * 0.45;
  const x = clamp(box.x - padX, 0, Math.max(0, source.width - 1));
  const y = clamp(box.y - padY * 0.85, 0, Math.max(0, source.height - 1));
  const width = clamp(box.width + padX * 2, 1, source.width - x);
  const height = clamp(box.height + padY * 1.7, 1, source.height - y);
  const scale = Math.max(1, minSide / Math.min(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, x, y, width, height, 0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

function facePatch(source: HTMLCanvasElement, box: Box): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(box.width));
  canvas.height = Math.max(1, Math.round(box.height));
  canvas
    .getContext("2d")
    ?.drawImage(source, box.x, box.y, box.width, box.height, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function previewUrl(canvas: HTMLCanvasElement): string {
  const max = 480;
  const scale = Math.min(1, max / Math.max(canvas.width, canvas.height));
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(canvas.width * scale));
  out.height = Math.max(1, Math.round(canvas.height * scale));
  out.getContext("2d")?.drawImage(canvas, 0, 0, out.width, out.height);
  return out.toDataURL("image/jpeg", 0.92);
}

/** How crisp the face patch is. Higher means sharper edges. */
function sharpness(canvas: HTMLCanvasElement): number {
  const sample = document.createElement("canvas");
  const width = Math.min(96, Math.max(8, canvas.width));
  const height = Math.max(8, Math.round((width * canvas.height) / Math.max(1, canvas.width)));
  sample.width = width;
  sample.height = height;
  const ctx = sample.getContext("2d", { willReadFrequently: true });
  if (!ctx) return 0;
  ctx.drawImage(canvas, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height).data;
  const gray = new Float64Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  }
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const center = gray[y * width + x] ?? 0;
      const lap =
        (gray[y * width + x - 1] ?? 0) +
        (gray[y * width + x + 1] ?? 0) +
        (gray[(y - 1) * width + x] ?? 0) +
        (gray[(y + 1) * width + x] ?? 0) -
        4 * center;
      sum += lap;
      sumSq += lap * lap;
      count++;
    }
  }
  if (count === 0) return 0;
  const mean = sum / count;
  return sumSq / count - mean * mean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function loadFaceApi(): Promise<FaceApi> {
  return new Promise((resolve, reject) => {
    const ready = "witness-faceapi-ready";
    const failed = "witness-faceapi-failed";
    const onReady = () => {
      cleanup();
      const api = window.__witnessFaceApi;
      if (!api) {
        reject(new Error("The face comparison could not load."));
        return;
      }
      resolve(api);
    };
    const onFailed = () => {
      cleanup();
      reject(new Error(window.__witnessFaceApiError || "The face comparison could not load."));
    };
    const cleanup = () => {
      window.removeEventListener(ready, onReady);
      window.removeEventListener(failed, onFailed);
    };
    window.addEventListener(ready, onReady);
    window.addEventListener(failed, onFailed);
    const script = document.createElement("script");
    script.type = "module";
    script.textContent = `
      import("/vendor/face-api.esm.js").then((mod) => {
        window.__witnessFaceApi = mod;
        window.dispatchEvent(new Event("${ready}"));
      }).catch((error) => {
        window.__witnessFaceApiError = error && error.message ? error.message : "The face comparison could not load.";
        window.dispatchEvent(new Event("${failed}"));
      });
    `;
    script.onerror = () => onFailed();
    document.head.appendChild(script);
  });
}

declare global {
  interface Window {
    __witnessFaceApi?: FaceApi;
    __witnessFaceApiError?: string;
  }
}
