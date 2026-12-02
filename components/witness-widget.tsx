"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  canvasFromBlob,
  captureStills,
  drawSquareFrame,
  frameBrightness,
  loadHuman,
  observe,
} from "@/lib/human";
import { faceSimilarity, samePerson } from "@/lib/match";
import { loadRecognizer, readFace, readIdFace } from "@/lib/recognize";
import {
  createSession,
  reduceSession,
  STEP_LABEL,
  STEPS,
  type SessionState,
} from "@/lib/session";
import { WITNESS_SOURCE, type WitnessResult } from "@/lib/types";

type Screen =
  | "intro"
  | "bad-reference"
  | "id"
  | "starting"
  | "live"
  | "matching"
  | "passed"
  | "unmatched"
  | "failed"
  | "camera-error"
  | "model-error";

type CheckMode = "liveness" | "match";

type IdStatus = "empty" | "reading" | "ready" | "no-face" | "unclear" | "unreadable" | "too-big";

const MIN_REFERENCE = 10;
const MAX_ID_BYTES = 12 * 1024 * 1024;

export function WitnessWidget({ referenceId = "" }: { referenceId?: string }) {
  const givenReference = referenceId.trim();
  const referenceTooShort =
    givenReference.length > 0 && givenReference.length < MIN_REFERENCE;
  const [screen, setScreen] = useState<Screen>(
    referenceTooShort ? "bad-reference" : "intro",
  );
  const [session, setSession] = useState<SessionState>(() => createSession(0));
  const [selfie, setSelfie] = useState("");
  const [idPortrait, setIdPortrait] = useState("");
  const [idStatus, setIdStatus] = useState<IdStatus>("empty");
  const [faceMatch, setFaceMatch] = useState<number | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<CheckMode>("liveness");

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const humanRef = useRef<Awaited<ReturnType<typeof loadHuman>> | null>(null);
  const sessionRef = useRef(session);
  const lastBoxRef = useRef<[number, number, number, number] | undefined>(
    undefined,
  );
  const referenceRef = useRef(givenReference);
  const idEmbeddingRef = useRef<number[] | null>(null);
  const idPortraitRef = useRef("");
  const idRequestRef = useRef(0);
  const modeRef = useRef<CheckMode>("liveness");
  const reportedRef = useRef(false);
  const startingRef = useRef(false);
  const aliveRef = useRef(true);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const router = useRouter();

  const leave = useCallback(() => {
    if (window.parent !== window) {
      publish({ type: "close" });
      return;
    }
    router.push("/");
  }, [router]);

  useEffect(() => {
    aliveRef.current = true;
    publish({ type: "ready" });
    primaryRef.current?.focus();
    return () => {
      aliveRef.current = false;
      stopStream(streamRef.current);
      streamRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") leave();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [leave]);

  useEffect(() => {
    if (screen !== "live") return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const human = humanRef.current;
    if (!video || !canvas || !human) return;

    let stopped = false;

    async function finishMatch(
      photo: string,
      matchCanvas: HTMLCanvasElement | null,
      passed: SessionState,
    ) {
      const idEmbedding = idEmbeddingRef.current;
      try {
        const live = matchCanvas ? await readFace(matchCanvas) : null;
        const distance =
          live && idEmbedding ? faceSimilarity(idEmbedding, live.embedding) : null;
        if (!aliveRef.current) return;
        setFaceMatch(distance);
        if (distance != null && samePerson(distance)) {
          if (!reportedRef.current) {
            reportedRef.current = true;
            publishPass(
              referenceRef.current,
              photo,
              passed,
              distance,
              idPortraitRef.current,
            );
          }
          setScreen("passed");
          return;
        }
        setScreen("unmatched");
      } catch {
        if (!aliveRef.current) return;
        setError("We couldn't compare the faces. Try again.");
        setScreen("model-error");
      }
    }

    async function loop() {
      while (!stopped && video && canvas && human) {
        if (video.readyState < 2 || !drawSquareFrame(video, canvas)) {
          await wait(40);
          continue;
        }
        try {
          const result = await human.detect(canvas);
          if (stopped) return;
          const box = result.face?.[0]?.boxRaw;
          if (box) lastBoxRef.current = [box[0], box[1], box[2], box[3]];
          const next = reduceSession(
            sessionRef.current,
            observe(result, frameBrightness(canvas), performance.now()),
          );
          sessionRef.current = next;
          setSession(next);
          if (next.phase.kind === "passed") {
            const stills = captureStills(video, lastBoxRef.current);
            const photo = stills?.displayUrl ?? "";
            setSelfie(photo);
            stopStream(streamRef.current);
            streamRef.current = null;
            stopped = true;
            if (modeRef.current === "liveness") {
              if (!reportedRef.current) {
                reportedRef.current = true;
                publishLiveness(referenceRef.current, photo, next);
              }
              setScreen("passed");
              return;
            }
            setScreen("matching");
            void finishMatch(photo, stills?.matchCanvas ?? null, next);
            return;
          }
          if (next.phase.kind === "failed") {
            stopStream(streamRef.current);
            streamRef.current = null;
            setScreen("failed");
            stopped = true;
          }
        } catch {
          if (stopped) return;
          setError("The face check stopped. Try again.");
          setScreen("model-error");
          stopped = true;
        }
      }
    }

    void loop();
    return () => {
      stopped = true;
    };
  }, [screen]);

  async function begin() {
    if (startingRef.current || referenceTooShort) return;
    if (modeRef.current === "match" && !idEmbeddingRef.current) {
      setScreen("id");
      return;
    }
    startingRef.current = true;
    setFaceMatch(undefined);
    setError("");
    setScreen("starting");
    try {
      if (!referenceRef.current) {
        referenceRef.current = `witness-${crypto.randomUUID()}`;
      }
      const [stream, human] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: "user",
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
        }),
        loadHuman(),
      ]);
      if (!aliveRef.current) {
        stopStream(stream);
        return;
      }
      const video = videoRef.current;
      if (!video) throw new Error("The camera view is missing.");
      streamRef.current = stream;
      humanRef.current = human;
      video.srcObject = stream;
      await video.play();
      const fresh = createSession(performance.now());
      sessionRef.current = fresh;
      setSession(fresh);
      setSelfie("");
      reportedRef.current = false;
      lastBoxRef.current = undefined;
      setScreen("live");
    } catch (caught) {
      stopStream(streamRef.current);
      streamRef.current = null;
      if (!aliveRef.current) return;
      const name = caught instanceof DOMException ? caught.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") {
        setError("Camera access was blocked.");
        setScreen("camera-error");
      } else if (name === "NotFoundError" || name === "OverconstrainedError") {
        setError("No camera was found on this device.");
        setScreen("camera-error");
      } else {
        setError(
          caught instanceof Error
            ? caught.message
            : "The face check could not start.",
        );
        setScreen("model-error");
      }
    } finally {
      startingRef.current = false;
    }
  }

  function startLiveness() {
    modeRef.current = "liveness";
    setMode("liveness");
    void begin();
  }

  function retry() {
    setFaceMatch(undefined);
    if (!streamRef.current || !humanRef.current) {
      void begin();
      return;
    }
    const fresh = createSession(performance.now());
    sessionRef.current = fresh;
    setSession(fresh);
    setSelfie("");
    reportedRef.current = false;
    setScreen("live");
  }

  function replaceId() {
    idRequestRef.current += 1;
    idEmbeddingRef.current = null;
    idPortraitRef.current = "";
    setIdPortrait("");
    setIdStatus("empty");
    setFaceMatch(undefined);
    setScreen("id");
  }

  async function onIdFile(file: File | undefined) {
    const request = ++idRequestRef.current;
    if (!file) return;
    if (file.size === 0 || file.size > MAX_ID_BYTES) {
      setIdStatus(file.size > MAX_ID_BYTES ? "too-big" : "unreadable");
      setIdPortrait("");
      idEmbeddingRef.current = null;
      idPortraitRef.current = "";
      return;
    }
    if (file.type && !file.type.startsWith("image/")) {
      setIdStatus("unreadable");
      setIdPortrait("");
      idEmbeddingRef.current = null;
      idPortraitRef.current = "";
      return;
    }
    setIdStatus("reading");
    setIdPortrait("");
    idEmbeddingRef.current = null;
    idPortraitRef.current = "";
    let canvas: HTMLCanvasElement;
    try {
      canvas = await canvasFromBlob(file);
    } catch {
      if (!aliveRef.current || idRequestRef.current !== request) return;
      setIdStatus("unreadable");
      return;
    }
    try {
      const face = await readIdFace(canvas);
      if (!aliveRef.current || idRequestRef.current !== request) return;
      if (face.status !== "ready") {
        setIdStatus(face.status);
        return;
      }
      idEmbeddingRef.current = face.embedding;
      idPortraitRef.current = face.portraitUrl;
      setIdPortrait(face.portraitUrl);
      setIdStatus("ready");
    } catch (caught) {
      if (!aliveRef.current || idRequestRef.current !== request) return;
      setIdStatus("empty");
      setError(
        caught instanceof Error ? caught.message : "The face check could not start.",
      );
      setScreen("model-error");
    }
  }

  const hint = session.phase.kind === "running" ? session.phase.hint : "";
  const progress = session.phase.kind === "running" ? session.phase.progress : 1;
  const activeStep = session.step;

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between px-5 pt-5 pb-2">
        <div>
          <p className="font-heading text-[1.35rem] leading-none tracking-tight">
            Witness
          </p>
          <p className="mt-1 text-xs tracking-wide text-muted-foreground uppercase">
            {sectionLabel(screen)}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close face check"
          onClick={leave}
        >
          <X />
        </Button>
      </header>

      <video
        ref={videoRef}
        className="pointer-events-none absolute h-px w-px opacity-0"
        playsInline
        muted
        autoPlay
      />

      <div className="flex min-h-0 flex-1 flex-col px-5 pb-6">
        {screen === "intro" && (
          <Intro onLiveness={startLiveness} buttonRef={primaryRef} />
        )}
        {screen === "bad-reference" && <BadReference />}
        {screen === "id" && (
          <IdStep
            status={idStatus}
            portrait={idPortrait}
            onFile={(file) => void onIdFile(file)}
            onStart={() => void begin()}
          />
        )}
        {screen === "starting" && <StatusBlock title="Getting ready…" body="Allow the camera when the browser asks. This takes a few seconds the first time." />}
        {screen === "matching" && (
          <StatusBlock
            title="Comparing the faces…"
            body="Checking the person at the camera against the face on the ID."
          />
        )}
        {screen === "live" && (
          <LiveStage
            canvasRef={canvasRef}
            hint={hint}
            progress={progress}
            activeStep={activeStep}
          />
        )}
        {screen === "passed" && (
          <Outcome
            tone="pass"
            title="Successful"
            body={mode === "liveness" ? "The live check passed." : faceMatchLine(faceMatch, true)}
            selfie={selfie}
            idPortrait={idPortrait}
            scores={session.phase.kind === "passed" ? session.phase.scores : null}
            faceMatch={mode === "liveness" ? undefined : faceMatch}
            action="Done"
            onAction={leave}
            secondary="Check again"
            onSecondary={retry}
          />
        )}
        {screen === "unmatched" && session.phase.kind === "passed" && (
          <Outcome
            tone="fail"
            title="Failed"
            body={faceMatchLine(faceMatch, false)}
            selfie={selfie}
            idPortrait={idPortrait}
            scores={session.phase.scores}
            faceMatch={faceMatch}
            action="Try the camera again"
            onAction={retry}
            secondary="Use a different ID"
            onSecondary={replaceId}
          />
        )}
        {screen === "failed" && session.phase.kind === "failed" && (
          <Outcome
            tone="fail"
            title="We couldn't confirm it"
            body={session.phase.message}
            scores={session.phase.scores}
            action="Try the camera again"
            onAction={retry}
            secondary={mode === "match" ? "Use a different ID" : undefined}
            onSecondary={mode === "match" ? replaceId : undefined}
          />
        )}
        {screen === "camera-error" && (
          <StatusBlock
            title="We can't use the camera"
            body={
              error ||
              "Allow camera access in the browser, then try again."
            }
            action="Try again"
            onAction={() => void begin()}
          />
        )}
        {screen === "model-error" && (
          <StatusBlock
            title="The face check stopped"
            body={error || "Check your connection and try again."}
            action="Try again"
            onAction={() => void begin()}
          />
        )}
      </div>
    </div>
  );
}

function Intro({
  onLiveness,
  buttonRef,
}: {
  onLiveness: () => void;
  buttonRef: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <div className="flex flex-1 flex-col justify-center">
      <h1 className="font-heading text-[2rem] leading-[1.15] tracking-tight">
        What should we check?
      </h1>
      <p className="mt-3 max-w-sm text-[15px] leading-6 text-muted-foreground">
        Choose a check. Face match is turned off for now.
      </p>
      <div className="mt-8 flex flex-col gap-3">
        <button
          ref={buttonRef}
          type="button"
          onClick={onLiveness}
          className="rounded-2xl border border-border bg-card px-4 py-4 text-left transition-colors hover:bg-secondary"
        >
          <span className="font-heading text-xl tracking-tight">Liveness</span>
          <span className="mt-1 block text-sm leading-5 text-muted-foreground">
            Look at the camera, blink, and turn your head.
          </span>
        </button>
        <div
          aria-disabled="true"
          className="rounded-2xl border border-border px-4 py-4 text-left opacity-45"
        >
          <span className="flex items-center justify-between gap-3">
            <span className="font-heading text-xl tracking-tight">Liveness + face match</span>
            <span className="text-[11px] tracking-wide text-muted-foreground uppercase">
              Unavailable
            </span>
          </span>
          <span className="mt-1 block text-sm leading-5 text-muted-foreground">
            Also compare the live face with a photo of an ID.
          </span>
        </div>
      </div>
    </div>
  );
}

function IdStep({
  status,
  portrait,
  onFile,
  onStart,
}: {
  status: IdStatus;
  portrait: string;
  onFile: (file: File | undefined) => void;
  onStart: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const note =
    status === "reading"
      ? "Looking for the face printed on the ID. This takes a few seconds the first time."
      : status === "ready"
        ? "This is the face we'll compare with the camera. If it isn't the portrait on the ID, upload a clearer photo."
        : status === "unclear"
          ? "This photo isn't clear enough. Upload a closer picture where the face on the ID is sharp."
          : status === "no-face"
            ? "We couldn't find a face. Upload a clearer picture of the portrait on the ID."
          : status === "too-big"
            ? "That photo is too large. Try one under 12 MB."
            : status === "unreadable"
              ? "We couldn't read that photo. Try a JPEG or PNG."
              : "Choose a picture that shows the face printed on the ID. It stays in this browser.";
  const problem = status === "no-face" || status === "unclear" || status === "too-big" || status === "unreadable";

  function pick() {
    const input = fileRef.current;
    if (!input) return;
    input.value = "";
    input.click();
  }

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col justify-center">
        <h1 className="font-heading text-[2rem] leading-[1.15] tracking-tight">
          Photo of your ID
        </h1>
        <p
          className={`mt-3 max-w-sm text-[15px] leading-6 ${problem ? "text-[#8d3a32]" : "text-muted-foreground"}`}
          role={problem ? "alert" : undefined}
          aria-live="polite"
        >
          {note}
        </p>
        {portrait && (
          // The crop was made in this browser from the photo just chosen.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={portrait}
            alt="Face found on the ID"
            className="mt-8 size-36 rounded-2xl object-cover"
          />
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="sr-only"
        aria-label="Photo of the ID"
        onChange={(event) => onFile(event.target.files?.[0])}
      />
      <div className="flex flex-col gap-3">
        {status === "ready" && (
          <Button variant="outline" className="h-12 w-full text-base" onClick={pick}>
            Choose another
          </Button>
        )}
        <Button
          className="h-12 w-full text-base"
          disabled={status === "reading"}
          onClick={status === "ready" ? onStart : pick}
        >
          {status === "reading" ? "Looking…" : status === "ready" ? "Open camera" : "Choose photo"}
        </Button>
      </div>
    </div>
  );
}

function BadReference() {
  return (
    <StatusBlock
      title="This check link is incomplete"
      body={`The reference id needs at least ${MIN_REFERENCE} characters so the business can match it to the right person.`}
    />
  );
}

function LiveStage({
  canvasRef,
  hint,
  progress,
  activeStep,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  hint: string;
  progress: number;
  activeStep: SessionState["step"];
}) {
  const turn = 289;
  const dash = Math.max(0, Math.min(1, progress)) * turn;
  return (
    <div className="flex flex-1 flex-col items-center justify-center">
      <div className="relative aspect-square w-[min(78%,280px)]">
        <div className="absolute inset-[7%] overflow-hidden rounded-full bg-[#141816]">
          <canvas
            ref={canvasRef}
            className="h-full w-full -scale-x-100 object-cover"
            aria-hidden
          />
        </div>
        <svg
          className="pointer-events-none absolute inset-0 text-[#1f6a45]"
          viewBox="0 0 100 100"
          aria-hidden
        >
          <circle
            cx="50"
            cy="50"
            r="46"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.18"
            strokeWidth="2"
          />
          {dash > 2 && (
            <circle
              cx="50"
              cy="50"
              r="46"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeDasharray={`${dash} ${turn}`}
              transform="rotate(-90 50 50)"
            />
          )}
        </svg>
      </div>
      <h1
        className="mt-8 text-center font-heading text-[1.7rem] leading-tight tracking-tight"
        aria-live="polite"
      >
        {hint}
      </h1>
      <ol className="mt-6 flex items-center gap-4 text-xs tracking-wide uppercase">
        {STEPS.map((step, index) => {
          const done = STEPS.indexOf(activeStep) > index;
          const current = step === activeStep;
          return (
            <li
              key={step}
              className={
                current
                  ? "font-semibold text-foreground"
                  : done
                    ? "text-[#1f6a45]"
                    : "text-muted-foreground"
              }
              aria-current={current ? "step" : undefined}
            >
              {STEP_LABEL[step]}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Outcome({
  tone,
  title,
  body,
  selfie,
  idPortrait,
  scores,
  faceMatch,
  action,
  onAction,
  secondary,
  onSecondary,
}: {
  tone: "pass" | "fail";
  title: string;
  body: string;
  selfie?: string;
  idPortrait?: string;
  scores: { looksReal: number | null; looksLive: number | null } | null;
  faceMatch?: number | null;
  action: string;
  onAction: () => void;
  secondary?: string;
  onSecondary?: () => void;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        {selfie || idPortrait ? (
          <div className="flex items-end gap-4">
            {selfie && (
              <figure>
                {/* Captured in this browser a moment ago. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={selfie}
                  alt="Photo taken during the face check"
                  className="size-28 rounded-full object-cover"
                />
                <figcaption className="mt-2 text-xs tracking-wide text-muted-foreground uppercase">
                  Camera
                </figcaption>
              </figure>
            )}
            {idPortrait && (
              <figure>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={idPortrait}
                  alt="Face from the ID"
                  className="size-28 rounded-2xl object-cover"
                />
                <figcaption className="mt-2 text-xs tracking-wide text-muted-foreground uppercase">
                  ID
                </figcaption>
              </figure>
            )}
          </div>
        ) : (
          <div
            className={`grid size-16 place-items-center rounded-full text-sm font-medium ${
              tone === "pass"
                ? "bg-[#e5f2ea] text-[#1f6a45]"
                : "bg-[#f8e8e4] text-[#8d3a32]"
            }`}
          >
            {tone === "pass" ? "Yes" : "No"}
          </div>
        )}
        <h1 className="mt-6 font-heading text-[2rem] leading-tight tracking-tight">
          {title}
        </h1>
        <p className="mt-3 max-w-xs text-[15px] leading-6 text-muted-foreground">
          {body}
        </p>
        {scores && (
          <dl className="mt-6 w-full max-w-xs space-y-2 text-left text-sm">
            <ScoreRow label="Looks like a real face" value={scores.looksReal} />
            <ScoreRow label="Looks like a live camera" value={scores.looksLive} />
            {faceMatch !== undefined && (
              <ScoreRow label="Face match" value={faceMatch} />
            )}
          </dl>
        )}
      </div>
      <div className="flex flex-col gap-3">
        {secondary && onSecondary && (
          <Button variant="outline" className="h-12 w-full text-base" onClick={onSecondary}>
            {secondary}
          </Button>
        )}
        <Button className="h-12 w-full text-base" onClick={onAction}>
          {action}
        </Button>
      </div>
    </div>
  );
}

function ScoreRow({
  label,
  value,
  distance = false,
}: {
  label: string;
  value: number | null;
  distance?: boolean;
}) {
  const shown =
    value == null || Number.isNaN(value)
      ? "—"
      : distance
        ? value.toFixed(2)
        : percent(value);
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border py-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium">{shown}</dd>
    </div>
  );
}

function StatusBlock({
  title,
  body,
  action,
  onAction,
}: {
  title: string;
  body: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col justify-center">
        <h1 className="font-heading text-[2rem] leading-tight tracking-tight">
          {title}
        </h1>
        <p className="mt-3 max-w-sm text-[15px] leading-6 text-muted-foreground">
          {body}
        </p>
      </div>
      {action && onAction && (
        <Button className="h-12 w-full text-base" onClick={onAction}>
          {action}
        </Button>
      )}
    </div>
  );
}

function sectionLabel(screen: Screen): string {
  if (screen === "intro" || screen === "bad-reference") return "Choose";
  if (screen === "id") return "ID photo";
  if (screen === "passed" || screen === "unmatched" || screen === "failed") return "Result";
  return "Camera";
}

function percent(value: number | null): string {
  if (value == null || Number.isNaN(value)) return "—";
  return `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`;
}

function faceMatchLine(value: number | null | undefined, passed: boolean): string {
  if (value == null || Number.isNaN(value)) {
    return "We couldn't compare this face with the ID. Try the camera again, in brighter light.";
  }
  return `Face match ${percent(value)}. ${passed ? "Successful" : "Failed"}.`;
}

function publish(message: Record<string, unknown> & { type: string }) {
  if (typeof window === "undefined" || window.parent === window) return;
  window.parent.postMessage(
    { source: WITNESS_SOURCE, ...message },
    window.location.origin,
  );
}

function publishLiveness(referenceId: string, photo: string, next: SessionState) {
  if (next.phase.kind !== "passed") return;
  const scores = next.phase.scores;
  if (scores.looksReal == null || scores.looksLive == null) return;
  const result: WitnessResult = {
    referenceId,
    status: "passed",
    completedAt: new Date().toISOString(),
    selfieDataUrl: photo,
    checks: {
      singleFace: true,
      centered: true,
      blinked: true,
      turnedLeft: true,
      turnedRight: true,
      looksReal: scores.looksReal,
      looksLive: scores.looksLive,
    },
  };
  publish({ type: "success", result });
}

function publishPass(
  referenceId: string,
  photo: string,
  next: SessionState,
  faceMatch: number,
  idPortrait: string,
) {
  if (next.phase.kind !== "passed") return;
  const scores = next.phase.scores;
  if (scores.looksReal == null || scores.looksLive == null) return;
  const result: WitnessResult = {
    referenceId,
    status: "passed",
    completedAt: new Date().toISOString(),
    selfieDataUrl: photo,
    idPortraitDataUrl: idPortrait,
    checks: {
      singleFace: true,
      centered: true,
      blinked: true,
      turnedLeft: true,
      turnedRight: true,
      samePerson: true,
      faceMatch,
      looksReal: scores.looksReal,
      looksLive: scores.looksLive,
    },
  };
  publish({ type: "success", result });
}

function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
