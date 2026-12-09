export type WitnessMetadata = Record<string, string | number | boolean | null>;

export type WitnessResult = {
  referenceId: string;
  metadata?: WitnessMetadata;
  status: "passed";
  completedAt: string;
  selfieDataUrl: string;
  idPortraitDataUrl?: string;
  /** Short code shown on the check. */
  seal?: string;
  checks: {
    singleFace: true;
    centered: true;
    blinked: true;
    turnedLeft: true;
    turnedRight: true;
    samePerson?: true;
    faceMatch?: number;
    looksReal: number;
    looksLive: number;
  };
};

export type WitnessOptions = {
  referenceId?: string;
  metadata?: WitnessMetadata;
  /** Name, color, font, and logo shown on the check. Omitted fields keep the Witness look. */
  theme?: {
    name?: string;
    color?: string;
    font?: string;
    fontUrl?: string;
    logo?: string;
  };
  /** Site that serves the check. Defaults to the public preview. */
  endpoint?: string;
  onSuccess?: (result: WitnessResult) => void;
  onError?: (error: { message: string }) => void;
  onClose?: () => void;
};

export default class Witness {
  constructor(options?: WitnessOptions);
  open(): void;
  close(): void;
}
