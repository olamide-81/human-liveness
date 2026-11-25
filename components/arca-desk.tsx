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

const SNIPPET = `<script src="/witness.js"></script>
<script>
  const witness = new Witness({
    referenceId: "${REFERENCE_ID}",
    onSuccess(result) { console.log(result); },
    onError(error) { console.log(error); },
    onClose() { console.log("closed"); },
  });

  document.querySelector("#verify").onclick = () => witness.open();
</script>`;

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
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-5 sm:px-8">
        <p className="font-heading text-xl tracking-tight">Witness</p>
        <p className="text-sm text-muted-foreground">Face check</p>
      </header>

      <main className="mx-auto grid w-full max-w-5xl gap-10 px-5 pb-16 sm:px-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-16">
        <section className="order-2 lg:order-1">
          <p className="text-sm font-medium tracking-wide text-[#1f6a45] uppercase">
            For your signup page
          </p>
          <h1 className="mt-3 max-w-xl font-heading text-4xl leading-[1.1] tracking-tight sm:text-5xl">
            Check that a real person is in front of the camera.
          </h1>
          <p className="mt-5 max-w-xl text-base leading-7 text-muted-foreground">
            Witness is a small window you put on your website. The person looks
            at the camera, blinks, and turns their head. The check runs on
            their device. You get a yes or no, a photo, and two scores.
          </p>
          <ul className="mt-6 space-y-2 text-sm leading-6">
            <li>A still photo should not pass.</li>
            <li>The photo stays in the browser until your page receives it.</li>
            <li>You match the result with your own reference id.</li>
          </ul>

          <div className="mt-8 rounded-2xl border border-border bg-card p-4">
            <p className="text-sm font-medium">Add it to a page</p>
            <pre className="mt-3 overflow-x-auto text-[13px] leading-6 whitespace-pre-wrap text-muted-foreground">
              <code>{SNIPPET}</code>
            </pre>
          </div>

          <p className="mt-6 max-w-xl text-sm leading-6 text-muted-foreground">
            This first version is a browser check. It is good at stopping a
            still photo. It is not yet as strict as a bank check that also runs
            on a server. A video of a face, played on another phone, can still
            get through. Use the result as a demo until you add that server
            check.
          </p>
        </section>

        <section className="order-1 lg:order-2 lg:pt-14">
          <div className="rounded-[28px] border border-border bg-card p-5 shadow-none">
            <div className="flex items-baseline justify-between">
              <p className="font-heading text-2xl tracking-tight">Arca</p>
              <p className="text-xs tracking-wide text-muted-foreground uppercase">
                Sample account
              </p>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Open an account
            </p>

            <ol className="mt-6 space-y-4">
              <li className="flex gap-3">
                <StepMark done>1</StepMark>
                <div>
                  <p className="text-sm font-medium">Your details</p>
                  <p className="text-sm text-muted-foreground">
                    Adaeze Okonkwo
                  </p>
                </div>
              </li>
              <li className="flex gap-3">
                <StepMark done={Boolean(result)} current={!result}>
                  2
                </StepMark>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">Confirm it&apos;s you</p>
                  {result ? (
                    <div className="mt-2 flex items-center gap-3">
                      {/* Captured in this browser a moment ago. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={result.selfieDataUrl}
                        alt="Photo from the face check"
                        className="size-12 rounded-full object-cover"
                      />
                      <p className="text-sm text-[#1f6a45]">Confirmed</p>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      A short camera check
                    </p>
                  )}
                </div>
              </li>
              <li className="flex gap-3">
                <StepMark>3</StepMark>
                <div>
                  <p className="text-sm font-medium">Review</p>
                  <p className="text-sm text-muted-foreground">
                    Waiting on the face check
                  </p>
                </div>
              </li>
            </ol>

            <Button
              className="mt-6 h-12 w-full text-base"
              disabled={!ready}
              onClick={openCheck}
            >
              {ready ? "Verify with camera" : "Loading the check…"}
            </Button>
            {error && (
              <p className="mt-3 text-sm text-[#8d3a32]" role="alert">
                {error}
              </p>
            )}
          </div>
        </section>

        <section className="order-3 lg:col-span-2">
          <h2 className="font-heading text-2xl tracking-tight">
            What your page receives
          </h2>
          {!result && !error && (
            <p className="mt-2 text-sm text-muted-foreground">
              Nothing yet. Run a check and the result will show up here.
            </p>
          )}
          {result && (
            <div className="mt-4 grid gap-4 lg:grid-cols-[180px_minmax(0,1fr)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={result.selfieDataUrl}
                alt="Photo returned to the sample page"
                className="h-44 w-full rounded-2xl object-cover lg:h-auto"
              />
              <pre className="overflow-x-auto rounded-2xl border border-border bg-card p-4 text-[13px] leading-6">
                <code>
                  {JSON.stringify(presentResult(result), null, 2)}
                </code>
              </pre>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

function presentResult(result: WitnessResult) {
  return {
    referenceId: result.referenceId,
    status: result.status,
    completedAt: formatLagos(result.completedAt),
    checks: result.checks,
    selfieDataUrl: "(photo attached)",
  };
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
