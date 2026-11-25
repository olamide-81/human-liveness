"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  capturePortrait,
  drawSquareFrame,
  frameBrightness,
  loadHuman,
  observe,
} from "@/lib/human";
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
  | "starting"
  | "live"
  | "passed"
  | "failed"
  | "camera-error"
  | "model-error";

const MIN_REFERENCE = 10;

export function WitnessWidget({ referenceId = "" }: { referenceId?: string }) {
  const givenReference = referenceId.trim();
  const referenceTooShort =
    givenReference.length > 0 && givenReference.length < MIN_REFERENCE;
  const [screen, setScreen] = useState<Screen>(
    referenceTooShort ? "bad-reference" : "intro",
  );
  const [session, setSession] = useState<SessionState>(() => createSession(0));
  const [selfie, setSelfie] = useState("");
  const [error, setError] = useState("");

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const humanRef = useRef<Awaited<ReturnType<typeof loadHuman>> | null>(null);
  const sessionRef = useRef(session);
  const lastBoxRef = useRef<[number, number, number, number] | undefined>(
    undefined,
  );
  const referenceRef = useRef(givenReference);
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
            const photo = capturePortrait(video, lastBoxRef.current);
            setSelfie(photo);
            if (!reportedRef.current) {
              reportedRef.current = true;
              publishPass(referenceRef.current, photo, next);
            }
            setScreen("passed");
            stopStream(streamRef.current);
            streamRef.current = null;
            stopped = true;
            return;
          }
          if (next.phase.kind === "failed") {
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
    startingRef.current = true;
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

  function retry() {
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
            Face check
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
          <Intro onStart={() => void begin()} buttonRef={primaryRef} />
        )}
        {screen === "bad-reference" && <BadReference />}
        {screen === "starting" && <StatusBlock title="Getting ready…" body="Allow the camera when the browser asks. This takes a few seconds the first time." />}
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
            title="You're confirmed"
            body="A live face was in front of the camera."
            selfie={selfie}
            scores={session.phase.kind === "passed" ? session.phase.scores : null}
            action="Done"
            onAction={leave}
          />
        )}
        {screen === "failed" && session.phase.kind === "failed" && (
          <Outcome
            tone="fail"
            title="We couldn't confirm it"
            body={session.phase.message}
            scores={session.phase.scores}
            action="Try again"
            onAction={retry}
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
            title="The face check didn't start"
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
  onStart,
  buttonRef,
}: {
  onStart: () => void;
  buttonRef: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col justify-center">
        <h1 className="font-heading text-[2rem] leading-[1.15] tracking-tight">
          Confirm it&apos;s you
        </h1>
        <p className="mt-3 max-w-sm text-[15px] leading-6 text-muted-foreground">
          We&apos;ll use your camera for a few seconds. Look ahead, blink, and
          turn your head. A photo will not pass.
        </p>
        <ol className="mt-8 space-y-3 text-sm">
          {[
            "Sit somewhere bright",
            "Take off sunglasses",
            "Only you should be in the picture",
          ].map((tip, index) => (
            <li key={tip} className="flex items-center gap-3">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary font-medium text-secondary-foreground">
                {index + 1}
              </span>
              {tip}
            </li>
          ))}
        </ol>
      </div>
      <Button
        ref={buttonRef}
        className="h-12 w-full text-base"
        onClick={onStart}
      >
        Open camera
      </Button>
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
  scores,
  action,
  onAction,
}: {
  tone: "pass" | "fail";
  title: string;
  body: string;
  selfie?: string;
  scores: { looksReal: number | null; looksLive: number | null } | null;
  action: string;
  onAction: () => void;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        {selfie ? (
          // The photo is a data URL captured a moment ago in this browser.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={selfie}
            alt="Photo taken during the face check"
            className="size-40 rounded-full object-cover"
          />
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
          </dl>
        )}
      </div>
      <Button className="h-12 w-full text-base" onClick={onAction}>
        {action}
      </Button>
    </div>
  );
}

function ScoreRow({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border py-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium">{percent(value)}</dd>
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

function percent(value: number | null): string {
  if (value == null || Number.isNaN(value)) return "—";
  return `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`;
}

function publish(message: Record<string, unknown> & { type: string }) {
  if (typeof window === "undefined" || window.parent === window) return;
  window.parent.postMessage(
    { source: WITNESS_SOURCE, ...message },
    window.location.origin,
  );
}

function publishPass(referenceId: string, photo: string, next: SessionState) {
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

function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
