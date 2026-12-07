/**
 * The face-check steps, with no camera code in this file so it can be tested on its own.
 *
 * The preview is mirrored, like a bathroom mirror. Human reports "left" and "right"
 * on the raw camera image, which is the opposite of what the person sees.
 * A turn toward the left of the screen is image-facing "right".
 */

export const STEPS = ["center", "blink", "left", "right", "hold"] as const;
export type Step = (typeof STEPS)[number];

export const STEP_LABEL: Record<Step, string> = {
  center: "Look",
  blink: "Blink",
  left: "Left",
  right: "Right",
  hold: "Hold",
};

const SESSION_MS = 50_000;
const CENTER_MS = 700;
const TURN_MS = 500;
const HOLD_MIN_MS = 1_400;
const HOLD_MAX_MS = 2_800;
const REAL_MIN = 0.5;
const LIVE_MIN = 0.5;

export type ImageFacing = "left" | "center" | "right" | "unknown";

/** Distances on the face mesh, divided by the face height so size does not matter. */
export type FaceMark = {
  eyeSpan: number;
  cheekSpan: number;
  noseY: number;
};

const EYE_SPAN = 0.09;
const CHEEK_SPAN = 0.12;
const NOSE_DROP = 0.08;

export function sameFace(locked: FaceMark, now: FaceMark): boolean {
  return (
    Math.abs(locked.eyeSpan - now.eyeSpan) <= EYE_SPAN &&
    Math.abs(locked.cheekSpan - now.cheekSpan) <= CHEEK_SPAN &&
    Math.abs(locked.noseY - now.noseY) <= NOSE_DROP
  );
}

export function faceMark(mesh: number[][] | undefined): FaceMark | undefined {
  if (!mesh || mesh.length < 455) return undefined;
  const dist = (a: number, b: number) => {
    const dx = mesh[a][0] - mesh[b][0];
    const dy = mesh[a][1] - mesh[b][1];
    return Math.hypot(dx, dy);
  };
  const height = dist(10, 152);
  const eye = dist(33, 263);
  if (height < 1e-4 || eye < 1e-4) return undefined;
  const midY = (mesh[33][1] + mesh[263][1]) / 2;
  return {
    eyeSpan: eye / height,
    cheekSpan: dist(234, 454) / height,
    noseY: (mesh[1][1] - midY) / height,
  };
}

export type Observation = {
  at: number;
  faceCount: number;
  centerX?: number;
  centerY?: number;
  faceWidth?: number;
  roll?: number;
  pitch?: number;
  real?: number;
  live?: number;
  blinkLeft: boolean;
  blinkRight: boolean;
  imageFacing: ImageFacing;
  brightness: number;
  /** Shape of the face from the mesh already running. Absent when the mesh is missing. */
  mark?: FaceMark;
};

export type Scores = {
  looksReal: number | null;
  looksLive: number | null;
};

export type FailureCode = "timeout" | "spoof" | "not-live" | "no-samples" | "swapped";

export type SessionPhase =
  | { kind: "running"; step: Step; hint: string; progress: number }
  | { kind: "passed"; scores: Scores }
  | { kind: "failed"; code: FailureCode; message: string; scores: Scores };

export type SessionState = {
  phase: SessionPhase;
  step: Step;
  startedAt: number;
  holdSince?: number;
  blinkSeen: boolean;
  blinkSeenAt?: number;
  /** Face shape locked while the person is looking straight, before the turns. */
  faceMark?: FaceMark;
  realSamples: number[];
  liveSamples: number[];
};

const STEP_HINT: Record<Step, string> = {
  center: "Look straight at the camera",
  blink: "Blink once, slowly",
  left: "Slowly turn your head left",
  right: "Slowly turn your head right",
  hold: "Look straight and hold still",
};

export function createSession(now: number): SessionState {
  return {
    phase: {
      kind: "running",
      step: "center",
      hint: STEP_HINT.center,
      progress: 0,
    },
    step: "center",
    startedAt: now,
    blinkSeen: false,
    realSamples: [],
    liveSamples: [],
  };
}

export function userFacing(imageFacing: ImageFacing): ImageFacing {
  if (imageFacing === "left") return "right";
  if (imageFacing === "right") return "left";
  return imageFacing;
}

export function reduceSession(prev: SessionState, obs: Observation): SessionState {
  if (prev.phase.kind !== "running") return prev;

  if (obs.at - prev.startedAt > SESSION_MS) {
    return fail(
      prev,
      "timeout",
      "Time ran out. Let's try that again.",
    );
  }

  const problem = framingProblem(obs, prev.step);
  if (problem) {
    return running(clearHold(prev), problem, obs.at);
  }

  const facing = userFacing(obs.imageFacing);

  if (prev.step === "center") {
    if (facing !== "center") return running(clearHold(prev), STEP_HINT.center, obs.at);
    const next = holdOrAdvance(prev, obs, CENTER_MS, "blink");
    if (next.step === "blink" && obs.mark) return { ...next, faceMark: obs.mark };
    return next;
  }

  if (prev.step === "blink") {
    const blinking = obs.blinkLeft || obs.blinkRight;
    if (blinking) {
      return running(
        { ...clearHold(prev), blinkSeen: true, blinkSeenAt: obs.at },
        "Open your eyes",
        obs.at,
      );
    }
    if (
      prev.blinkSeen &&
      prev.blinkSeenAt != null &&
      obs.at - prev.blinkSeenAt < 1_200
    ) {
      return advance(prev, "left", obs.at);
    }
    if (prev.blinkSeen) {
      return running(
        { ...clearHold(prev), blinkSeen: false, blinkSeenAt: undefined },
        STEP_HINT.blink,
        obs.at,
      );
    }
    return running(clearHold(prev), STEP_HINT.blink, obs.at);
  }

  if (prev.step === "left" || prev.step === "right") {
    if (facing !== prev.step) {
      return running(clearHold(prev), STEP_HINT[prev.step], obs.at);
    }
    const next = prev.step === "left" ? "right" : "hold";
    return holdOrAdvance(prev, obs, TURN_MS, next);
  }

  if (facing !== "center") return running(clearHold(prev), STEP_HINT.hold, obs.at);
  if (prev.faceMark && obs.mark && !sameFace(prev.faceMark, obs.mark)) {
    return fail(
      prev,
      "swapped",
      "The face changed. The person who started has to stay in view until the end.",
    );
  }

  const state: SessionState = {
    ...prev,
    holdSince: prev.holdSince ?? obs.at,
    realSamples: pushSample(prev.realSamples, obs.real),
    liveSamples: pushSample(prev.liveSamples, obs.live),
  };
  const held = obs.at - (state.holdSince as number);
  const hasSamples = state.realSamples.length > 0 && state.liveSamples.length > 0;
  if (held < HOLD_MIN_MS || (!hasSamples && held < HOLD_MAX_MS)) {
    return running(state, STEP_HINT.hold, obs.at);
  }
  return judge(state);
}

function framingProblem(obs: Observation, step: Step): string | null {
  if (obs.brightness < 38) return "Find a brighter spot";
  if (obs.faceCount <= 0) return "Move your face into the circle";
  if (obs.faceCount > 1) return "Only one person should be in view";
  if (obs.centerX == null || obs.centerY == null || obs.faceWidth == null) {
    return "Move your face into the circle";
  }
  if (obs.faceWidth < 0.26) return "Move a little closer";
  if (obs.faceWidth > 0.8) return "Move a little back";
  const turning = step === "left" || step === "right";
  const slackX = turning ? 0.24 : 0.13;
  const slackY = turning ? 0.22 : 0.15;
  if (
    Math.abs(obs.centerX - 0.5) > slackX ||
    Math.abs(obs.centerY - 0.5) > slackY
  ) {
    return "Center your face in the circle";
  }
  if (!turning && obs.roll != null && Math.abs(obs.roll) > 0.5) {
    return "Hold your head upright";
  }
  if (!turning && obs.pitch != null && Math.abs(obs.pitch) > 0.45) {
    return "Look straight, not up or down";
  }
  return null;
}

function holdOrAdvance(
  prev: SessionState,
  obs: Observation,
  neededMs: number,
  next: Step,
): SessionState {
  const since = prev.holdSince ?? obs.at;
  const state = { ...prev, holdSince: since };
  if (obs.at - since < neededMs) return running(state, STEP_HINT[prev.step], obs.at);
  return advance(state, next, obs.at);
}

function advance(prev: SessionState, step: Step, now: number): SessionState {
  const state: SessionState = {
    ...prev,
    step,
    holdSince: undefined,
    blinkSeen: false,
    blinkSeenAt: undefined,
  };
  return running(state, STEP_HINT[step], now);
}

function clearHold(prev: SessionState): SessionState {
  if (prev.holdSince == null) return prev;
  return { ...prev, holdSince: undefined };
}

function running(state: SessionState, hint: string, now: number): SessionState {
  return {
    ...state,
    phase: {
      kind: "running",
      step: state.step,
      hint,
      progress: progressFor(state, now),
    },
  };
}

function progressFor(state: SessionState, now: number): number {
  const index = STEPS.indexOf(state.step);
  const slice = 1 / STEPS.length;
  const needed =
    state.step === "center" ? CENTER_MS : state.step === "hold" ? HOLD_MIN_MS : TURN_MS;
  let partial = 0;
  if (state.holdSince != null) {
    partial = Math.min(1, Math.max(0, (now - state.holdSince) / needed));
  }
  if (state.step === "blink" && state.blinkSeen) partial = 0.65;
  return Math.min(1, index * slice + partial * slice);
}

function fail(
  prev: SessionState,
  code: FailureCode,
  message: string,
): SessionState {
  return {
    ...prev,
    holdSince: undefined,
    phase: { kind: "failed", code, message, scores: scoresOf(prev) },
  };
}

function judge(state: SessionState): SessionState {
  const scores = scoresOf(state);
  if (scores.looksReal == null || scores.looksLive == null) {
    return {
      ...state,
      holdSince: undefined,
      phase: {
        kind: "failed",
        code: "no-samples",
        message: "We couldn't finish the face check. Try again in brighter light.",
        scores,
      },
    };
  }
  if (scores.looksReal < REAL_MIN || lastOf(state.realSamples) < REAL_MIN) {
    return {
      ...state,
      holdSince: undefined,
      phase: {
        kind: "failed",
        code: "spoof",
        message: "This looks like a photo or a screen, not a live person.",
        scores,
      },
    };
  }
  if (scores.looksLive < LIVE_MIN || lastOf(state.liveSamples) < LIVE_MIN) {
    return {
      ...state,
      holdSince: undefined,
      phase: {
        kind: "failed",
        code: "not-live",
        message: "We couldn't tell that a live person was in front of the camera.",
        scores,
      },
    };
  }
  return {
    ...state,
    holdSince: undefined,
    phase: { kind: "passed", scores },
  };
}

function scoresOf(state: SessionState): Scores {
  return {
    looksReal: median(state.realSamples),
    looksLive: median(state.liveSamples),
  };
}

function pushSample(samples: number[], value: number | undefined): number[] {
  if (typeof value !== "number" || Number.isNaN(value)) return samples;
  const next = samples.length >= 12 ? samples.slice(1) : samples.slice();
  next.push(value);
  return next;
}

function lastOf(values: number[]): number {
  return values.length === 0 ? 0 : values[values.length - 1];
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const value =
    sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.round(value * 100) / 100;
}
