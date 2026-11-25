import type { ImageFacing, Observation } from "@/lib/session";

const FRAME = 480;

type Box = [number, number, number, number];

type Detection = {
  face: Array<{
    boxRaw?: Box;
    real?: number;
    live?: number;
    rotation?: { angle: { roll: number; pitch: number; yaw: number } } | null;
  }>;
  gesture?: Array<{ gesture: string } & Record<string, number | string>>;
};

type HumanInstance = {
  load: () => Promise<void>;
  warmup: () => Promise<void>;
  detect: (input: HTMLCanvasElement) => Promise<Detection>;
};

type HumanModule = {
  default: new (config: Record<string, unknown>) => HumanInstance;
};

const humanConfig = {
  backend: "webgl",
  modelBasePath: "/models",
  debug: false,
  cacheModels: true,
  warmup: "face",
  filter: { enabled: true, equalization: false, flip: false },
  gesture: { enabled: true },
  face: {
    enabled: true,
    detector: {
      rotation: false,
      maxDetected: 2,
      minConfidence: 0.5,
      skipFrames: 0,
      skipTime: 0,
    },
    mesh: { enabled: true, skipFrames: 0, skipTime: 0 },
    iris: { enabled: true, skipFrames: 0, skipTime: 0 },
    emotion: { enabled: false },
    description: { enabled: false },
    attention: { enabled: false },
    antispoof: { enabled: true, skipFrames: 0, skipTime: 0 },
    liveness: { enabled: true, skipFrames: 0, skipTime: 0 },
    gear: { enabled: false },
  },
  body: { enabled: false },
  hand: { enabled: false },
  object: { enabled: false },
  segmentation: { enabled: false },
};

let loading: Promise<HumanInstance> | null = null;

export function loadHuman(): Promise<HumanInstance> {
  if (!loading) {
    loading = importHuman()
      .then(async (mod) => {
        const human = new mod.default(humanConfig);
        await human.load();
        await human.warmup();
        return human;
      })
      .catch((error: unknown) => {
        loading = null;
        throw error;
      });
  }
  return loading;
}

/**
 * Load the browser build from /vendor without letting the bundler pull in
 * the Node entry, which asks for a native TensorFlow package.
 */
function importHuman(): Promise<HumanModule> {
  return new Promise((resolve, reject) => {
    const ready = "witness-human-ready";
    const failed = "witness-human-failed";
    const onReady = () => {
      cleanup();
      const ctor = window.__witnessHuman;
      if (!ctor) {
        reject(new Error("The face check could not load."));
        return;
      }
      resolve({ default: ctor });
    };
    const onFailed = () => {
      cleanup();
      reject(new Error(window.__witnessHumanError || "The face check could not load."));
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
      import("/vendor/human.esm.js").then((mod) => {
        window.__witnessHuman = mod.default;
        window.dispatchEvent(new Event("${ready}"));
      }).catch((error) => {
        window.__witnessHumanError = error && error.message ? error.message : "The face check could not load.";
        window.dispatchEvent(new Event("${failed}"));
      });
    `;
    script.onerror = () => onFailed();
    document.head.appendChild(script);
  });
}

declare global {
  interface Window {
    __witnessHuman?: HumanModule["default"];
    __witnessHumanError?: string;
  }
}

export function drawSquareFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
): boolean {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || video.videoWidth === 0 || video.videoHeight === 0) return false;
  if (canvas.width !== FRAME) canvas.width = FRAME;
  if (canvas.height !== FRAME) canvas.height = FRAME;
  const side = Math.min(video.videoWidth, video.videoHeight);
  const sx = (video.videoWidth - side) / 2;
  const sy = (video.videoHeight - side) / 2;
  ctx.drawImage(video, sx, sy, side, side, 0, 0, FRAME, FRAME);
  return true;
}

export function frameBrightness(canvas: HTMLCanvasElement): number {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || canvas.width === 0) return 0;
  const sample = 24;
  const data = ctx.getImageData(
    Math.floor(canvas.width / 2 - sample),
    Math.floor(canvas.height / 2 - sample),
    sample * 2,
    sample * 2,
  ).data;
  let sum = 0;
  const pixels = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  }
  return pixels === 0 ? 0 : sum / pixels;
}

export function observe(
  result: Detection,
  brightness: number,
  at: number,
): Observation {
  const faces = result.face ?? [];
  const face = faces[0];
  const gestures = (result.gesture ?? []).flatMap((gesture) =>
    "face" in gesture ? [gesture.gesture] : [],
  );
  let imageFacing: ImageFacing = "unknown";
  if (gestures.includes("facing center")) imageFacing = "center";
  else if (gestures.includes("facing left")) imageFacing = "left";
  else if (gestures.includes("facing right")) imageFacing = "right";

  const box = face?.boxRaw;
  return {
    at,
    faceCount: faces.length,
    centerX: box ? box[0] + box[2] / 2 : undefined,
    centerY: box ? box[1] + box[3] / 2 : undefined,
    faceWidth: box ? box[2] : undefined,
    roll: face?.rotation?.angle.roll,
    pitch: face?.rotation?.angle.pitch,
    real: typeof face?.real === "number" ? face.real : undefined,
    live: typeof face?.live === "number" ? face.live : undefined,
    blinkLeft: gestures.includes("blink left eye"),
    blinkRight: gestures.includes("blink right eye"),
    imageFacing,
    brightness,
  };
}

export function capturePortrait(
  video: HTMLVideoElement,
  box?: [number, number, number, number],
): string {
  const canvas = document.createElement("canvas");
  const out = 480;
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext("2d");
  if (!ctx || video.videoWidth === 0) return "";
  const side = Math.min(video.videoWidth, video.videoHeight);
  const cropX = (video.videoWidth - side) / 2;
  const cropY = (video.videoHeight - side) / 2;
  let x = 0;
  let y = 0;
  let w = 1;
  let h = 1;
  if (box) {
    const padX = box[2] * 0.45;
    const padY = box[3] * 0.55;
    x = clamp(box[0] - padX, 0, 1);
    y = clamp(box[1] - padY * 0.85, 0, 1);
    w = clamp(box[2] + padX * 2, 0.2, 1 - x);
    h = clamp(box[3] + padY * 1.7, 0.2, 1 - y);
  }
  ctx.translate(out, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(
    video,
    cropX + x * side,
    cropY + y * side,
    w * side,
    h * side,
    0,
    0,
    out,
    out,
  );
  return canvas.toDataURL("image/jpeg", 0.92);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
