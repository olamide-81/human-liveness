"use client";

import { useEffect, useState } from "react";
import { WitnessWidget } from "@/components/witness-widget";
import type { WitnessMetadata } from "@/lib/types";

export default function EmbedPage() {
  const [ready, setReady] = useState(false);
  const [reference, setReference] = useState("");
  const [metadata, setMetadata] = useState<WitnessMetadata | undefined>(undefined);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setReference(params.get("reference") ?? "");
    setMetadata(readMetadata(params.get("metadata")));
    setReady(true);
  }, []);

  if (!ready) return <EmbedFallback />;
  return <WitnessWidget referenceId={reference} metadata={metadata} />;
}

function readMetadata(raw: string | null): WitnessMetadata | undefined {
  if (!raw || raw.length > 1500) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
    const metadata: WitnessMetadata = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean" ||
        value === null
      ) {
        metadata[key] = value;
      }
    }
    return Object.keys(metadata).length > 0 ? metadata : undefined;
  } catch {
    return undefined;
  }
}

function EmbedFallback() {
  return (
    <div className="grid h-dvh place-items-center bg-background px-6 text-sm text-muted-foreground">
      Opening the face check…
    </div>
  );
}
