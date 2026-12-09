"use client";

import { useEffect, useState } from "react";
import { WitnessWidget } from "@/components/witness-widget";
import type { WitnessMetadata, WitnessTheme } from "@/lib/types";

export default function EmbedPage() {
  const [ready, setReady] = useState(false);
  const [reference, setReference] = useState("");
  const [metadata, setMetadata] = useState<WitnessMetadata | undefined>(undefined);
  const [theme, setTheme] = useState<WitnessTheme | undefined>(undefined);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setReference(params.get("reference") ?? "");
    setMetadata(readMetadata(params.get("metadata")));
    setTheme(readTheme(params.get("theme")));
    setReady(true);
  }, []);

  if (!ready) return <EmbedFallback />;
  return <WitnessWidget referenceId={reference} metadata={metadata} theme={theme} />;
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

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function readTheme(raw: string | null): WitnessTheme | undefined {
  if (!raw || raw.length > 1500) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
    const source = parsed as Record<string, unknown>;
    const theme: WitnessTheme = {};
    if (typeof source.name === "string") {
      const name = source.name.trim().slice(0, 40);
      if (name) theme.name = name;
    }
    if (typeof source.color === "string" && HEX_COLOR.test(source.color)) {
      theme.color = source.color;
    }
    if (typeof source.font === "string" && isFontName(source.font)) {
      theme.font = source.font.trim().slice(0, 40);
    }
    if (typeof source.fontUrl === "string" && isFontFile(source.fontUrl)) {
      theme.fontUrl = source.fontUrl;
    }
    if (theme.fontUrl && !theme.font) theme.font = "HostBrand";
    if (typeof source.logo === "string" && isHttpsLogo(source.logo)) {
      theme.logo = source.logo;
    }
    return theme.name || theme.color || theme.logo || theme.font ? theme : undefined;
  } catch {
    return undefined;
  }
}

function isHttpsLogo(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function isFontName(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9 .'-]{0,39}$/.test(value.trim());
}

function isFontFile(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && /\.(woff2|woff|ttf|otf)$/i.test(url.pathname);
  } catch {
    return false;
  }
}

function EmbedFallback() {
  return (
    <div className="grid h-dvh place-items-center bg-background px-6 text-sm text-muted-foreground">
      Opening the face check…
    </div>
  );
}
