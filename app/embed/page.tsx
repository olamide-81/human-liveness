import { Suspense } from "react";
import { WitnessWidget } from "@/components/witness-widget";

export default function EmbedPage({
  searchParams,
}: {
  searchParams: Promise<{ reference?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<EmbedFallback />}>
      <EmbedFrame searchParams={searchParams} />
    </Suspense>
  );
}

async function EmbedFrame({
  searchParams,
}: {
  searchParams: Promise<{ reference?: string | string[] }>;
}) {
  const params = await searchParams;
  const reference = typeof params.reference === "string" ? params.reference : "";
  return <WitnessWidget referenceId={reference} />;
}

function EmbedFallback() {
  return (
    <div className="grid h-dvh place-items-center bg-background px-6 text-sm text-muted-foreground">
      Opening the face check…
    </div>
  );
}
