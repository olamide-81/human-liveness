/**
 * Face comparison uses EdgeFace. face-api finds the face and its landmarks.
 * Those landmarks line the face up, then EdgeFace turns it into a 512-number
 * descriptor. Cosine similarity decides whether the two faces are the same person.
 */

import { ALIGN_SIZE, ALIGN_TEMPLATE, fivePoints, similarityTransform, type Point } from "@/lib/align";
import { DESCRIPTOR_LENGTH } from "@/lib/match";
import { publicUrl } from "@/lib/public-url";

type Box = { x: number; y: number; width: number; height: number };

type DetectOptions = { minConfidence?: number; maxResults?: number };

type Marked = {
  score: number;
  box: Box;
  landmarks: Point[];
};

type DetectTask = Promise<unknown> & {
  withFaceLandmarks: () => Promise<RawMarked[]>;
};

type RawMarked = {
  score?: number;
  box?: Box;
  detection?: { score?: number; box?: Box };
  landmarks?: { positions?: Point[] };
};

type FaceApi = {
  nets: {
    ssdMobilenetv1: { loadFromUri: (uri: string) => Promise<void> };
    faceLandmark68Net: { loadFromUri: (uri: string) => Promise<void> };
  };
  SsdMobilenetv1Options: new (options?: DetectOptions) => DetectOptions;
  detectAllFaces: (input: HTMLCanvasElement, options?: DetectOptions) => DetectTask;
};

type OrtTensor = {
  data: ArrayLike<number>;
  dispose: () => void;
};

type OrtSession = {
  inputNames: string[];
  outputNames: string[];
  run: (feeds: Record<string, unknown>) => Promise<Record<string, OrtTensor>>;
};

type Ort = {
  env: { wasm: { wasmPaths: string; numThreads: number } };
  InferenceSession: {
    create: (url: string, options: Record<string, unknown>) => Promise<OrtSession>;
  };
  Tensor: new (type: string, data: Float32Array, dims: number[]) => OrtTensor;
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

const MODEL_PATH = publicUrl("/models/faceapi");
const EDGE_PATH = publicUrl("/models/edgeface/edgeface_xs_gamma_06.onnx");

let loading: Promise<FaceApi> | null = null;
let edgeSession: OrtSession | null = null;
let runtime: Ort | null = null;

export function loadRecognizer(): Promise<FaceApi> {
  if (!loading) {
    loading = Promise.all([loadFaceApi(), loadOrt()])
      .then(async ([api, ort]) => {
        await api.nets.ssdMobilenetv1.loadFromUri(MODEL_PATH);
        await api.nets.faceLandmark68Net.loadFromUri(MODEL_PATH);
        edgeSession = await ort.InferenceSession.create(EDGE_PATH, {
          executionProviders: ["wasm"],
        });
        runtime = ort;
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
  const found = await describe(source);
  const face = largest(found);
  if (!face) return null;
  return { embedding: face.embedding, portraitUrl: previewUrl(cropRegion(source, face.box, 320)) };
}

/**
 * The portrait printed on an ID. The largest face wins, so a smaller ghost
 * image is ignored. A face that is too small, too uncertain, or too soft is
 * refused, and the person is asked for a clearer photo.
 */
export async function readIdFace(source: HTMLCanvasElement): Promise<IdFace> {
  const api = await loadRecognizer();
  const loose = new api.SsdMobilenetv1Options({ minConfidence: 0.2, maxResults: 6 });
  const found = await describe(source, loose);
  const face = largest(found);
  if (!face) return { status: "no-face" };

  const side = Math.min(face.box.width, face.box.height);
  if (face.score < MIN_FACE_SCORE || side < MIN_FACE_SIDE) {
    return { status: "unclear" };
  }
  if (sharpness(facePatch(source, face.box)) < MIN_SHARPNESS) {
    return { status: "unclear" };
  }

  return {
    status: "ready",
    embedding: face.embedding,
    portraitUrl: previewUrl(cropRegion(source, face.box, 360)),
  };
}

async function describe(
  source: HTMLCanvasElement,
  options?: DetectOptions,
): Promise<Array<Marked & { embedding: number[] }>> {
  const api = await loadRecognizer();
  const session = edgeSession;
  const ort = runtime;
  if (!session || !ort) return [];
  const marked = await detect(api, source, options);
  const described = [];
  for (const face of marked) {
    const aligned = alignCanvas(source, face.landmarks);
    if (!aligned) continue;
    const embedding = await embed(ort, session, aligned);
    if (!embedding) continue;
    described.push({ ...face, embedding });
  }
  return described;
}

async function detect(
  api: FaceApi,
  source: HTMLCanvasElement,
  options?: DetectOptions,
): Promise<Marked[]> {
  const raw = await api.detectAllFaces(source, options).withFaceLandmarks();
  const faces: Marked[] = [];
  for (const face of raw) {
    const detection = face.detection ?? face;
    const box = detection.box;
    const score = detection.score;
    const positions = face.landmarks?.positions;
    if (!box || typeof score !== "number" || !positions) continue;
    const landmarks = fivePoints(positions);
    if (!landmarks) continue;
    faces.push({ score, box, landmarks });
  }
  return faces;
}

function alignCanvas(source: HTMLCanvasElement, landmarks: Point[]): HTMLCanvasElement | null {
  const transform = similarityTransform(landmarks, ALIGN_TEMPLATE);
  if (!transform) return null;
  const canvas = document.createElement("canvas");
  canvas.width = ALIGN_SIZE;
  canvas.height = ALIGN_SIZE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.setTransform(transform.a, transform.b, transform.c, transform.d, transform.e, transform.f);
  ctx.drawImage(source, 0, 0);
  return canvas;
}

async function embed(ort: Ort, session: OrtSession, aligned: HTMLCanvasElement): Promise<number[] | null> {
  const ctx = aligned.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const pixels = ctx.getImageData(0, 0, ALIGN_SIZE, ALIGN_SIZE).data;
  const area = ALIGN_SIZE * ALIGN_SIZE;
  const channels = new Float32Array(3 * area);
  for (let i = 0; i < area; i++) {
    const red = pixels[i * 4] ?? 0;
    const green = pixels[i * 4 + 1] ?? 0;
    const blue = pixels[i * 4 + 2] ?? 0;
    channels[i] = (red - 127.5) / 127.5;
    channels[area + i] = (green - 127.5) / 127.5;
    channels[area * 2 + i] = (blue - 127.5) / 127.5;
  }
  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];
  if (!inputName || !outputName) return null;
  const tensor = new ort.Tensor("float32", channels, [1, 3, ALIGN_SIZE, ALIGN_SIZE]);
  const output = await session.run({ [inputName]: tensor });
  tensor.dispose();
  const values = output[outputName];
  if (!values) return null;
  const raw = Array.from(values.data, (value) => Number(value));
  values.dispose();
  if (raw.length !== DESCRIPTOR_LENGTH) return null;
  let norm = 0;
  for (const value of raw) {
    if (!Number.isFinite(value)) return null;
    norm += value * value;
  }
  norm = Math.sqrt(norm);
  if (!norm) return null;
  return raw.map((value) => value / norm);
}

function largest<T extends { box: Box }>(faces: T[]): T | null {
  let best: T | null = null;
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
      import("${publicUrl("/vendor/face-api.esm.js")}").then((mod) => {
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

function loadOrt(): Promise<Ort> {
  return new Promise((resolve, reject) => {
    const ready = "witness-ort-ready";
    const failed = "witness-ort-failed";
    const onReady = () => {
      cleanup();
      const ort = window.__witnessOrt;
      if (!ort) {
        reject(new Error("The face comparison could not load."));
        return;
      }
      resolve(ort);
    };
    const onFailed = () => {
      cleanup();
      reject(new Error(window.__witnessOrtError || "The face comparison could not load."));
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
      import("${publicUrl("/vendor/ort/ort.wasm.min.mjs")}").then((mod) => {
        const ort = mod.default && mod.default.InferenceSession ? mod.default : mod;
        ort.env.wasm.wasmPaths = "${publicUrl("/vendor/ort/")}";
        ort.env.wasm.numThreads = 1;
        window.__witnessOrt = ort;
        window.dispatchEvent(new Event("${ready}"));
      }).catch((error) => {
        window.__witnessOrtError = error && error.message ? error.message : "The face comparison could not load.";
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
    __witnessOrt?: Ort;
    __witnessOrtError?: string;
  }
}
