"use client";

import { useEffect, useState } from "react";
import { WitnessWidget } from "@/components/witness-widget";

export default function EmbedPage() {
  const [reference, setReference] = useState<string | null>(null);

  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get("reference");
    setReference(value ?? "");
  }, []);

  if (reference === null) return <EmbedFallback />;
  return <WitnessWidget referenceId={reference} />;
}

function EmbedFallback() {
  return (
    <div className="grid h-dvh place-items-center bg-background px-6 text-sm text-muted-foreground">
      Opening the face check…
    </div>
  );
}
