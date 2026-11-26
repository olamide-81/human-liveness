"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { WitnessError, WitnessResult } from "@/lib/types";

const REFERENCE_ID = "arca-adaeze-001";

type WitnessHandle = {
  open: () => void;
  close: () => void;
};

type WitnessCtor = new (options: {
  referenceId?: string;
  onSuccess?: (result: WitnessResult) => void;
  onError?: (error: WitnessError) => void;
  onClose?: () => void;
}) => WitnessHandle;

declare global {
  interface Window {
    Witness?: WitnessCtor;
  }
}

export function ArcaDesk() {
  const [ready, setReady] = useState(false);
  const [result, setResult] = useState<WitnessResult | null>(null);
  const [error, setError] = useState("");
  const [widget, setWidget] = useState<WitnessHandle | null>(null);

  useEffect(() => {
    const markReady = () => setReady(true);
    if (window.Witness) {
      const timer = window.setTimeout(markReady, 0);
      return () => window.clearTimeout(timer);
    }
    let script = document.querySelector<HTMLScriptElement>(
      "script[data-witness-loader]",
    );
    if (!script) {
      script = document.createElement("script");
      script.src = "/witness.js";
      script.async = true;
      script.dataset.witnessLoader = "true";
      script.onerror = () =>
        setError("The face check could not load. Refresh the page.");
      document.body.appendChild(script);
    }
    script.addEventListener("load", markReady);
    return () => script?.removeEventListener("load", markReady);
  }, []);

  function openCheck() {
    const Ctor = window.Witness;
    if (!Ctor) return;
    widget?.close();
    const next = new Ctor({
      referenceId: REFERENCE_ID,
      onSuccess(payload) {
        setResult(payload);
        setError("");
      },
      onError(payload) {
        setError(payload.message);
      },
      onClose() {
        setWidget(null);
      },
    });
    setWidget(next);
    next.open();
  }

  return (
    <div className="min-h-full bg-background text-foreground">
      <header className="mx-auto flex w-full max-w-lg items-center justify-between px-5 py-5 sm:px-0">
        <p className="font-heading text-xl tracking-tight">Witness</p>
        <p className="text-sm text-muted-foreground">Sample</p>
      </header>

      <main className="mx-auto w-full max-w-lg px-5 pb-16 sm:px-0">
        <p className="text-sm font-medium tracking-wide text-[#1f6a45] uppercase">
          Try it yourself
        </p>
        <h1 className="mt-3 font-heading text-4xl leading-[1.1] tracking-tight">
          A short face check, the way a signup would ask for it.
        </h1>
        <p className="mt-4 text-base leading-7 text-muted-foreground">
          Pretend you are opening an Arca account. Add a photo of an ID, then
          do a short camera check. Both stay in this browser, and you can close
          it at any time.
        </p>

        <section className="mt-8 rounded-[28px] border border-border bg-card p-5">
          <div className="flex items-baseline justify-between">
            <p className="font-heading text-2xl tracking-tight">Arca</p>
            <p className="text-xs tracking-wide text-muted-foreground uppercase">
              Sample account
            </p>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">Open an account</p>

          <ol className="mt-6 space-y-4">
            <li className="flex gap-3">
              <StepMark done>1</StepMark>
              <div>
                <p className="text-sm font-medium">Your details</p>
                <p className="text-sm text-muted-foreground">Adaeze Okonkwo</p>
              </div>
            </li>
            <li className="flex gap-3">
              <StepMark done={Boolean(result)} current={!result}>
                2
              </StepMark>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">Confirm it&apos;s you</p>
                <p className="text-sm text-muted-foreground">
                  {result
                    ? "ID and camera check finished"
                    : "An ID photo, then a camera check"}
                </p>
              </div>
            </li>
            <li className="flex gap-3">
              <StepMark done={Boolean(result)}>3</StepMark>
              <div>
                <p className="text-sm font-medium">Review</p>
                <p className="text-sm text-muted-foreground">
                  {result ? "Ready for a person to review" : "Waiting on the face check"}
                </p>
              </div>
            </li>
          </ol>

          <Button
            className="mt-6 h-12 w-full text-base"
            disabled={!ready}
            onClick={openCheck}
          >
            {ready
              ? result
                ? "Check again"
                : "Verify with ID"
              : "Loading the check…"}
          </Button>
          {error && (
            <p className="mt-3 text-sm text-[#8d3a32]" role="alert">
              {error}
            </p>
          )}
        </section>

        {result && <Confirmation result={result} />}

        <p className="mt-8 text-sm leading-6 text-muted-foreground">
          A still photo held up to the camera should not pass. A video of a
          face, played on another phone, can still get through. The face on the
          ID has to match the person at the camera.
        </p>
      </main>
    </div>
  );
}

function Confirmation({ result }: { result: WitnessResult }) {
  return (
    <section className="mt-4 rounded-[28px] border border-border bg-card p-5">
      <div className="flex items-center gap-4">
        <div className="flex gap-2">
          {/* Captured in this browser a moment ago. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={result.selfieDataUrl}
            alt="Photo from the camera"
            className="size-16 rounded-full object-cover"
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={result.idPortraitDataUrl}
            alt="Face from the ID"
            className="size-16 rounded-2xl object-cover"
          />
        </div>
        <div>
          <p className="font-heading text-xl tracking-tight">You&apos;re confirmed</p>
          <p className="text-sm text-muted-foreground">
            {formatLagos(result.completedAt)}
          </p>
        </div>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-3 text-sm">
        <Score label="Looks like a real face" value={result.checks.looksReal} />
        <Score label="Looks like a live camera" value={result.checks.looksLive} />
        <Score label="Matches the ID" value={result.checks.faceMatch} />
      </dl>
    </section>
  );
}

function Score({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl bg-secondary px-3 py-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-medium text-[#1f6a45]">
        {Math.round(value * 100)}%
      </dd>
    </div>
  );
}

function formatLagos(iso: string): string {
  const formatted = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
  return `${formatted} Lagos`;
}

function StepMark({
  children,
  done = false,
  current = false,
}: {
  children: ReactNode;
  done?: boolean;
  current?: boolean;
}) {
  return (
    <span
      className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-xs ${
        done
          ? "bg-[#1f6a45] text-white"
          : current
            ? "border border-[#1f6a45] text-[#1f6a45]"
            : "border border-border text-muted-foreground"
      }`}
    >
      {done ? <Check className="size-3.5" /> : children}
    </span>
  );
}
