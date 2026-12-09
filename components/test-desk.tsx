"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { publicUrl } from "@/lib/public-url";
import type { WitnessError, WitnessResult } from "@/lib/types";

const REFERENCE_ID = "witness-test-001";

const SCRIPT_TAG = `<script src="https://olamide-81.github.io/human-liveness-preview/witness.js"></script>
<script>
  var check = new Witness({
    referenceId: "user_123",
    metadata: { name: "Ada" },
    theme: {
      name: "Paxalpay",
      color: "#0B6E4F",
      font: "Paxalpay Sans",
      fontUrl: "https://paxalpay.example/font.woff2",
      logo: "https://paxalpay.example/logo.svg"
    },
    onSuccess: function (result) {
      fetch("https://their-api.example/liveness", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(result)
      });
    }
  });
  check.open();
</script>`;

type WitnessHandle = {
  open: () => void;
  close: () => void;
};

type WitnessCtor = new (options: {
  referenceId?: string;
  metadata?: Record<string, string | number | boolean | null>;
  theme?: { name?: string; color?: string; font?: string; fontUrl?: string; logo?: string };
  endpoint?: string;
  onSuccess?: (result: WitnessResult) => void;
  onError?: (error: WitnessError) => void;
  onClose?: () => void;
}) => WitnessHandle;

declare global {
  interface Window {
    Witness?: WitnessCtor;
  }
}

export function TestDesk() {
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
      script.src = publicUrl("/witness.js");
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
      metadata: { name: "Ada" },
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
        <Link href="/docs" className="text-sm text-muted-foreground">
          Guide
        </Link>
      </header>

      <main className="mx-auto w-full max-w-lg px-5 pb-16 sm:px-0">
        <p className="text-sm font-medium tracking-wide text-[#1f6a45] uppercase">
          Try it
        </p>
        <h1 className="mt-3 font-heading text-4xl leading-[1.1] tracking-tight">
          Check that a live person is at the camera.
        </h1>
        <p className="mt-4 text-base leading-7 text-muted-foreground">
          The check stays in this browser. You can close it at any time.
        </p>

        <section className="mt-8 rounded-[28px] border border-border bg-card p-5">
          <p className="font-heading text-2xl tracking-tight">Face check</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {result ? "Last check passed." : "Liveness only, for now."}
          </p>
          <Button
            className="mt-6 h-12 w-full text-base"
            disabled={!ready}
            onClick={openCheck}
          >
            {ready ? (result ? "Check again" : "Start check") : "Loading the check…"}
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
          face, played on another phone, can still get through.
        </p>

        <section className="mt-10">
          <p className="text-sm font-medium tracking-wide text-[#1f6a45] uppercase">
            Use it
          </p>
          <h2 className="mt-3 font-heading text-2xl tracking-tight">
            Add the check to your site.
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            One script tag. Your page sends a reference and any details you
            already know. The result comes back here, and your own server
            sends it to your API.{" "}
            <Link href="/docs" className="text-foreground underline underline-offset-4">
              Read the guide
            </Link>
            .
          </p>
          <pre className="mt-4 overflow-x-auto rounded-2xl bg-[#1c1915] p-4 text-xs leading-5 text-[#f6f3ec]">
            {SCRIPT_TAG}
          </pre>
        </section>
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
          {result.idPortraitDataUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={result.idPortraitDataUrl}
              alt="Face from the ID"
              className="size-16 rounded-2xl object-cover"
            />
          )}
        </div>
        <div>
          <p className="font-heading text-xl tracking-tight">Successful</p>
          <p className="text-sm text-muted-foreground">
            {formatLagos(result.completedAt)}
          </p>
          <p className="text-sm text-muted-foreground">
            {result.referenceId}
            {result.metadata?.name ? ` · ${String(result.metadata.name)}` : ""}
          </p>
        </div>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-3 text-sm">
        <Score label="Looks like a real face" value={result.checks.looksReal} />
        <Score label="Looks like a live camera" value={result.checks.looksLive} />
        {result.checks.faceMatch != null && (
          <Score label="Face match" value={result.checks.faceMatch} />
        )}
      </dl>
    </section>
  );
}

function Score({
  label,
  value,
  distance = false,
}: {
  label: string;
  value: number;
  distance?: boolean;
}) {
  return (
    <div className="rounded-2xl bg-secondary px-3 py-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-medium text-[#1f6a45]">
        {distance ? value.toFixed(2) : `${Math.round(value * 100)}%`}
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
