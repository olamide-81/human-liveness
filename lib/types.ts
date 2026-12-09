export type WitnessScores = {
  /** Higher means the face looks like a real person, not a print or a screen. 0 to 1. */
  looksReal: number;
  /** Higher means the camera image looks live, not a recording. 0 to 1. */
  looksLive: number;
};

export type WitnessMetadata = Record<string, string | number | boolean | null>;

/** Display-only brand for the check. Absent fields keep the Witness look. */
export type WitnessTheme = {
  name?: string;
  color?: string;
  /** Font family name, such as Paxalpay Sans. */
  font?: string;
  /** https address of a .woff2, .woff, .ttf, or .otf file for font. */
  fontUrl?: string;
  logo?: string;
};

export type WitnessResult = {
  referenceId: string;
  /** Values the host page sent in. Absent when the host sent none. */
  metadata?: WitnessMetadata;
  status: "passed";
  completedAt: string;
  selfieDataUrl: string;
  /** Crop of the face found on the uploaded ID. Absent on a liveness-only check. */
  idPortraitDataUrl?: string;
  /** Short code shown on the check, so the same opening can be matched later. */
  seal?: string;
  checks: {
    singleFace: true;
    centered: true;
    blinked: true;
    turnedLeft: true;
    turnedRight: true;
    /** Present when the live face and the ID face cleared the match line. */
    samePerson?: true;
    /** Cosine similarity of the two EdgeFace descriptors. 40% or more, as shown, is a match. */
    faceMatch?: number;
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
