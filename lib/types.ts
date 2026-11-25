export type WitnessScores = {
  /** Higher means the face looks like a real person, not a print or a screen. 0 to 1. */
  looksReal: number;
  /** Higher means the camera image looks live, not a recording. 0 to 1. */
  looksLive: number;
};

export type WitnessResult = {
  referenceId: string;
  status: "passed";
  completedAt: string;
  selfieDataUrl: string;
  checks: {
    singleFace: true;
    centered: true;
    blinked: true;
    turnedLeft: true;
    turnedRight: true;
  } & WitnessScores;
};

export type WitnessError = {
  message: string;
};

export const WITNESS_SOURCE = "witness" as const;

export type WitnessMessage =
  | { source: typeof WITNESS_SOURCE; type: "ready" }
  | { source: typeof WITNESS_SOURCE; type: "success"; result: WitnessResult }
  | { source: typeof WITNESS_SOURCE; type: "error"; error: WitnessError }
  | { source: typeof WITNESS_SOURCE; type: "close" };
