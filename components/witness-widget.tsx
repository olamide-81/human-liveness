"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { X, Lock } from "lucide-react";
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
import { WITNESS_SOURCE, type WitnessMetadata, type WitnessResult, type WitnessTheme } from "@/lib/types";

type Screen =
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

export function WitnessWidget({
  referenceId = "",
  metadata,
  theme,
}: {
  referenceId?: string;
  metadata?: WitnessMetadata;
  theme?: WitnessTheme;
}) {
  const givenReference = referenceId.trim();
  const referenceTooShort =
    givenReference.length > 0 && givenReference.length < MIN_REFERENCE;
  const [screen, setScreen] = useState<Screen>(
    referenceTooShort ? "bad-reference" : "starting",
  );
  const [session, setSession] = useState<SessionState>(() => createSession(0));
  const [selfie, setSelfie] = useState("");
  const [idPortrait, setIdPortrait] = useState("");
  const [idStatus, setIdStatus] = useState<IdStatus>("empty");
  const [faceMatch, setFaceMatch] = useState<number | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [faceReady, setFaceReady] = useState(false);
  const [logoVisible, setLogoVisible] = useState(Boolean(theme?.logo));
  const [seal, setSeal] = useState("");
  const mode = "liveness" as CheckMode;

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const humanRef = useRef<Awaited<ReturnType<typeof loadHuman>> | null>(null);
  const sessionRef = useRef(session);
  const lastBoxRef = useRef<[number, number, number, number] | undefined>(
    undefined,
  );
  const referenceRef = useRef(givenReference);
  const metadataRef = useRef(metadata);
  const sealRef = useRef("");
  const idEmbeddingRef = useRef<number[] | null>(null);
  const idPortraitRef = useRef("");
  const idRequestRef = useRef(0);
  const modeRef = useRef<CheckMode>("liveness");
  const reportedRef = useRef(false);
  const livePortraitRef = useRef<{ displayUrl: string; matchCanvas: HTMLCanvasElement } | null>(null);
  const attemptRef = useRef(0);
  const aliveRef = useRef(true);
  const readyRef = useRef(false);
  const openedRef = useRef(false);
  const router = useRouter();

  useEffect(() => {
    let alive = true;
    void makeSeal(givenReference).then((value) => {
      if (!alive) return;
      sealRef.current = value;
      setSeal(value);
    });
    return () => {
      alive = false;
    };
  }, [givenReference]);

  useEffect(() => {
    const family = theme?.font;
    const url = theme?.fontUrl;
    if (!family || !url || typeof FontFace === "undefined") return;
    let cancelled = false;
    const face = new FontFace(family, `url("${url}")`);
    void face.load().then((loaded) => {
      if (cancelled) return;
      document.fonts.add(loaded);
    }).catch(() => {
      /* The named font stays as a fallback if the file cannot load. */
    });
    return () => {
      cancelled = true;
    };
  }, [theme?.font, theme?.fontUrl]);

  const leave = useCallback(() => {
    if (window.opener && !window.opener.closed) {
      publish({ type: "close" });
      window.close();
      return;
    }
    if (window.parent !== window) {
      publish({ type: "close" });
      return;
    }
    router.push("/");
  }, [router]);

  useEffect(() => {
    aliveRef.current = true;
    publish({ type: "ready" });
    void loadHuman().catch(() => {
      /* The camera step shows this if the check still cannot load. */
    });
    if (!referenceTooShort && !openedRef.current) {
      openedRef.current = true;
      modeRef.current = "liveness";
      void begin();
    }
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
    if (!video || !canvas) return;

    let stopped = false;
    let shown = "";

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
              metadataRef.current,
              sealRef.current,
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
      while (!stopped && video && canvas) {
        if (video.readyState < 2) {
          await wait(50);
          continue;
        }
        const human = humanRef.current;
        if (!readyRef.current || !human) {
          await wait(50);
          continue;
        }
        const started = performance.now();
        if (!drawSquareFrame(video, canvas)) {
          await wait(50);
          continue;
        }
        try {
          const scoring = sessionRef.current.step === "hold";
          const result = await human.detect(canvas, {
            face: {
              antispoof: { skipFrames: scoring ? 0 : 99, skipTime: scoring ? 0 : 300 },
              liveness: { skipFrames: scoring ? 0 : 99, skipTime: scoring ? 0 : 300 },
            },
          });
          if (stopped) return;
          const box = result.face?.[0]?.boxRaw;
          if (box) lastBoxRef.current = [box[0], box[1], box[2], box[3]];
          const previousStep = sessionRef.current.step;
          const next = reduceSession(
            sessionRef.current,
            observe(result, frameBrightness(canvas), performance.now()),
          );
          sessionRef.current = next;
          if (previousStep === "center" && next.step === "blink") {
            const stills = captureStills(video, lastBoxRef.current);
            if (stills) livePortraitRef.current = stills;
          }
          const view = sessionView(next);
          if (view !== shown) {
            shown = view;
            setSession(next);
          }
          if (next.phase.kind === "passed") {
            const stills = livePortraitRef.current;
            const photo = stills?.displayUrl ?? "";
            stopStream(streamRef.current);
            streamRef.current = null;
            stopped = true;
            if (!photo || !stills) {
              setError("We couldn't keep the live photo. Try again.");
              setScreen("model-error");
              return;
            }
            setSelfie(photo);
            if (modeRef.current === "liveness") {
              if (!reportedRef.current) {
                reportedRef.current = true;
                publishLiveness(
                  referenceRef.current,
                  photo,
                  next,
                  metadataRef.current,
                  sealRef.current,
                );
              }
              setScreen("passed");
              return;
            }
            setScreen("matching");
            void finishMatch(photo, stills.matchCanvas, next);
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
        const spare = 80 - (performance.now() - started);
        if (spare > 0) await wait(spare);
      }
    }

    void loop();
    return () => {
      stopped = true;
    };
  }, [screen]);

  async function begin() {
    if (referenceTooShort) return;
    if (modeRef.current === "match" && !idEmbeddingRef.current) {
      setScreen("id");
      return;
    }
    const attempt = ++attemptRef.current;
    const current = () => aliveRef.current && attemptRef.current === attempt;
    setFaceMatch(undefined);
    setError("");
    readyRef.current = false;
    humanRef.current = null;
    livePortraitRef.current = null;
    setFaceReady(false);
    setScreen("starting");
    try {
      if (!referenceRef.current) {
        referenceRef.current = `witness-${crypto.randomUUID()}`;
      }
      const stream = await openCamera();
      if (!current()) {
        stopStream(stream);
        return;
      }
      const video = videoRef.current;
      if (!video) throw new Error("The camera view is missing.");
      streamRef.current = stream;
      video.muted = true;
      video.defaultMuted = true;
      video.playsInline = true;
      video.srcObject = stream;
      await withTimeout(video.play(), 8000, "The camera picture didn't start.");
      if (!current()) return;
      setScreen("live");
      const human = await loadHuman();
      if (!current()) {
        stopStream(stream);
        return;
      }
      const fresh = createSession(performance.now());
      sessionRef.current = fresh;
      setSession(fresh);
      setSelfie("");
    reportedRef.current = false;
    livePortraitRef.current = null;
    lastBoxRef.current = undefined;
      humanRef.current = human;
      readyRef.current = true;
      setFaceReady(true);
    } catch (caught) {
      stopStream(streamRef.current);
      streamRef.current = null;
      if (!current()) return;
      const name = caught instanceof DOMException ? caught.name : "";
      if (
        name === "NotAllowedError" ||
        name === "SecurityError" ||
        name === "NotFoundError" ||
        name === "OverconstrainedError" ||
        name === "NotSupportedError" ||
        name === "AbortError"
      ) {
        setError(cameraErrorText(name));
        setScreen("camera-error");
      } else {
        setError(
          caught instanceof Error
            ? caught.message
            : "The face check could not start.",
        );
        setScreen("model-error");
      }
    }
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
    livePortraitRef.current = null;
    readyRef.current = true;
    setFaceReady(true);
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
    <div
      className="flex h-dvh flex-col bg-background text-foreground"
      style={brandStyle(theme)}
    >
      <header className="flex items-center justify-between px-5 pt-5 pb-2">
        <div className="flex items-center gap-3">
          {theme?.logo && logoVisible && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={theme.logo}
              alt=""
              className="size-8 object-contain"
              onError={() => setLogoVisible(false)}
            />
          )}
          <div>
            <p className="font-heading text-[1.35rem] leading-none tracking-tight">
              {theme?.name || "Witness"}
            </p>
            <p className="mt-1 text-xs tracking-wide text-muted-foreground uppercase">
              {sectionLabel(screen)}
            </p>
          </div>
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

      <canvas
        ref={canvasRef}
        className="pointer-events-none fixed top-0 -left-[1200px] h-px w-px"
        aria-hidden
      />

      <div className="flex min-h-0 flex-1 flex-col px-5 pb-6">
        {screen === "bad-reference" && <BadReference />}
        {screen === "id" && (
          <IdStep
            status={idStatus}
            portrait={idPortrait}
            onFile={(file) => void onIdFile(file)}
            onStart={() => void begin()}
          />
        )}
        {screen === "starting" && (
          <StatusBlock
            title="Getting ready…"
            body="Allow the camera when your browser asks."
          />
        )}
        {screen === "matching" && (
          <StatusBlock
            title="Comparing the faces…"
            body="Checking the person at the camera against the face on the ID."
          />
        )}
        <LiveStage
          videoRef={videoRef}
          visible={screen === "live"}
          hint={faceReady ? hint : "Starting the face check…"}
          progress={faceReady ? progress : 0}
          activeStep={activeStep}
          showSteps={faceReady}
        />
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
              "Allow the camera in your browser, then try again. On a phone, open this page in Safari or Chrome."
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
      <p className="flex items-center justify-center gap-2 px-5 pt-2 pb-4 text-[11px] tracking-wide text-muted-foreground">
        <Lock className="size-3" aria-hidden />
        <span>Secured</span>
        {seal && <span className="font-mono text-foreground">{seal}</span>}
      </p>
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
  videoRef,
  visible,
  hint,
  progress,
  activeStep,
  showSteps,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  visible: boolean;
  hint: string;
  progress: number;
  activeStep: SessionState["step"];
  showSteps: boolean;
}) {
  const turn = 289;
  const dash = Math.max(0, Math.min(1, progress)) * turn;
  return (
    <div
      className={
        visible
          ? "flex min-h-0 flex-1 flex-col items-center justify-center"
          : "pointer-events-none fixed top-0 -left-[1200px] h-[320px] w-[320px]"
      }
    >
      <div className="relative aspect-square w-[min(78%,280px)]">
        <div className="absolute inset-[7%] overflow-hidden rounded-full bg-[#141816]">
          <video
            ref={videoRef}
            className="h-full w-full -scale-x-100 object-cover"
            playsInline
            muted
            autoPlay
          />
        </div>
        {visible && (
          <svg
            className="pointer-events-none absolute inset-0 text-primary"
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
        )}
      </div>
      {visible && (
        <h1
          className="mt-8 text-center font-heading text-[1.7rem] leading-tight tracking-tight"
          aria-live="polite"
        >
          {hint}
        </h1>
      )}
      {visible && showSteps && (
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
                      ? "text-primary"
                      : "text-muted-foreground"
                }
                aria-current={current ? "step" : undefined}
              >
                {STEP_LABEL[step]}
              </li>
            );
          })}
        </ol>
      )}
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
                ? "bg-primary/15 text-primary"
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
  if (screen === "bad-reference") return "Choose";
  if (screen === "id") return "ID photo";
  if (screen === "passed" || screen === "unmatched" || screen === "failed") return "Result";
  return "Camera";
}

function sessionView(state: SessionState): string {
  if (state.phase.kind !== "running") return state.phase.kind;
  return `${state.step}|${state.phase.hint}|${Math.round(state.phase.progress * 25)}`;
}

function openCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return Promise.reject(
      new DOMException("This browser can't use the camera.", "NotSupportedError"),
    );
  }
  const small = {
    audio: false,
    video: {
      facingMode: "user",
      width: { ideal: 640, max: 640 },
      height: { ideal: 480, max: 480 },
      frameRate: { ideal: 24 },
    },
  };
  return withTimeout(
    navigator.mediaDevices.getUserMedia(small),
    20000,
    "The camera didn't respond. Allow the camera, then try again. On a phone, open this page in Safari or Chrome.",
  ).catch((error: unknown) => {
    const name = error instanceof DOMException ? error.name : "";
    if (name !== "OverconstrainedError" && name !== "NotFoundError") throw error;
    return withTimeout(
      navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user" } }),
      15000,
      "The camera didn't respond. Allow the camera, then try again. On a phone, open this page in Safari or Chrome.",
    );
  }).catch((error: unknown) => {
    const name = error instanceof DOMException ? error.name : "";
    if (name !== "OverconstrainedError" && name !== "NotFoundError") throw error;
    return withTimeout(
      navigator.mediaDevices.getUserMedia({ audio: false, video: true }),
      15000,
      "The camera didn't respond. Allow the camera, then try again.",
    );
  });
}

function cameraErrorText(name: string): string {
  if (name === "NotAllowedError" || name === "SecurityError" || name === "AbortError") {
    return "Camera access was blocked. Allow the camera, then try again. On a phone, open this page in Safari or Chrome.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "No camera was found on this device.";
  }
  return "This browser can't open the camera. Open the page in Safari or Chrome.";
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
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

function brandStyle(theme?: WitnessTheme): CSSProperties | undefined {
  if (!theme?.color && !theme?.font) return undefined;
  const style: CSSProperties & Record<string, string> = {};
  if (theme.color) {
    style["--primary"] = theme.color;
    style["--ring"] = theme.color;
  }
  if (theme.font) {
    const stack = `"${theme.font}", ui-sans-serif, system-ui, sans-serif`;
    style.fontFamily = stack;
    style["--font-outfit"] = stack;
    style["--font-fraunces"] = stack;
  }
  return style;
}

async function makeSeal(referenceId: string): Promise<string> {
  const nonce = crypto.getRandomValues(new Uint8Array(16));
  const prefix = new TextEncoder().encode(`${referenceId}\n${Date.now()}\n`);
  const mixed = new Uint8Array(prefix.length + nonce.length);
  mixed.set(prefix);
  mixed.set(nonce, prefix.length);
  const digest = await crypto.subtle.digest("SHA-256", mixed);
  return [...new Uint8Array(digest)]
    .slice(0, 4)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

function hostOrigin(): string | null {
  if (typeof window === "undefined") return null;
  const value = new URLSearchParams(window.location.search).get("host");
  if (!value) return null;
  try {
    const origin = new URL(value).origin;
    return origin === "null" ? null : origin;
  } catch {
    return null;
  }
}

function publish(message: Record<string, unknown> & { type: string }) {
  if (typeof window === "undefined") return;
  const payload = { source: WITNESS_SOURCE, ...message };
  const host = hostOrigin();
  if (window.parent !== window) {
    window.parent.postMessage(payload, host ?? window.location.origin);
  }
  if (window.opener && !window.opener.closed) {
    window.opener.postMessage(payload, host ?? "*");
  }
}

function withMetadata(result: WitnessResult, metadata?: WitnessMetadata): WitnessResult {
  return metadata ? { ...result, metadata } : result;
}

function withSeal(result: WitnessResult, seal?: string): WitnessResult {
  return seal ? { ...result, seal } : result;
}

function publishLiveness(
  referenceId: string,
  photo: string,
  next: SessionState,
  metadata?: WitnessMetadata,
  seal?: string,
) {
  if (next.phase.kind !== "passed") return;
  const scores = next.phase.scores;
  if (scores.looksReal == null || scores.looksLive == null) return;
  const result = withMetadata(
    {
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
  },
    metadata,
  );
  publish({ type: "success", result: withSeal(result, seal) });
}

function publishPass(
  referenceId: string,
  photo: string,
  next: SessionState,
  faceMatch: number,
  idPortrait: string,
  metadata?: WitnessMetadata,
  seal?: string,
) {
  if (next.phase.kind !== "passed") return;
  const scores = next.phase.scores;
  if (scores.looksReal == null || scores.looksLive == null) return;
  const result = withMetadata(
    {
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
  },
    metadata,
  );
  publish({ type: "success", result: withSeal(result, seal) });
}

function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
