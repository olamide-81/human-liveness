import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Witness — guide",
  description:
    "Add the Witness face check to a site, brand it, and send the result to your own API.",
};

const SCRIPT = `<script src="https://olamide-81.github.io/human-liveness-preview/witness.js"></script>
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

const RESULT = `{
  "referenceId": "user_123",
  "metadata": { "name": "Ada" },
  "status": "passed",
  "completedAt": "2026-12-09T12:00:00.000Z",
  "selfieDataUrl": "data:image/jpeg;base64,...",
  "seal": "A4F29C1B",
  "checks": {
    "singleFace": true,
    "centered": true,
    "blinked": true,
    "turnedLeft": true,
    "turnedRight": true,
    "looksReal": 0.91,
    "looksLive": 0.84
  }
}`;

export default function DocsPage() {
  return (
    <div className="min-h-full bg-background text-foreground">
      <header className="mx-auto flex w-full max-w-lg items-center justify-between px-5 py-5 sm:px-0">
        <p className="font-heading text-xl tracking-tight">Witness</p>
        <Link href="/" className="text-sm text-muted-foreground">
          Try it
        </Link>
      </header>

      <main className="mx-auto w-full max-w-lg px-5 pb-20 sm:px-0">
        <p className="text-sm font-medium tracking-wide text-[#1f6a45] uppercase">
          Guide
        </p>
        <h1 className="mt-3 font-heading text-4xl leading-[1.1] tracking-tight">
          Add the check to your site.
        </h1>
        <p className="mt-4 text-base leading-7 text-muted-foreground">
          One script tag. The check runs in the visitor’s browser, with their
          camera. Your page receives the result and sends it to your own API.
          Witness does not store the person, and it does not call your API.
        </p>

        <Section title="Add the script">
          <p>
            Put this on the page where a person should prove they are at the
            camera. <Code>open()</Code> starts the check.
          </p>
          <CodeBlock>{SCRIPT}</CodeBlock>
        </Section>

        <Section title="What you send">
          <Field name="referenceId" text="Your id for this person. Any length is accepted, and it comes back on the result." />
          <Field
            name="metadata"
            text="Details you already know, such as a name. Values can be text, numbers, true, false, or null. They come back on the result unchanged."
          />
          <Field
            name="theme"
            text="Your brand on the check. Leave out any field you want to keep as Witness."
          />
          <Field
            name="onSuccess"
            text="Runs when the check passes. This is where your page sends the result to your server."
          />
          <Field
            name="onError"
            text="Runs when the check cannot open, for example when a phone blocks the window."
          />
          <Field name="onClose" text="Runs when the person closes the check." />
        </Section>

        <Section title="Use your brand">
          <p>
            The check opens on the Witness site, so your own stylesheet cannot
            reach it. Pass <Code>theme</Code> instead.
          </p>
          <Field name="theme.name" text="Replaces the word Witness in the header. Up to 40 characters." />
          <Field
            name="theme.color"
            text="The accent on the ring, the completed steps, and the buttons. Use #RGB or #RRGGBB, such as #0B6E4F."
          />
          <Field
            name="theme.logo"
            text="An https address of an image, shown beside the name. An http address is ignored. If the image fails to load, the name stays."
          />
          <Field
            name="theme.font"
            text="The typeface for the check, such as Paxalpay Sans. Letters, numbers, spaces, and hyphens only, up to 40 characters."
          />
          <Field
            name="theme.fontUrl"
            text="An https address of a .woff2, .woff, .ttf, or .otf file for that typeface. The check loads it in the browser."
          />
          <p>
            The theme is only for display. It is not included in the result
            your API receives.
          </p>
        </Section>

        <Section title="The secured line">
          <p>
            Every check shows a small line: a lock, the word Secured, and an
            8-character code. The code is a SHA-256 fingerprint of this
            opening. The same code comes back on the result as <Code>seal</Code>,
            so your server can keep the mark the person saw.
          </p>
        </Section>

        <Section title="What comes back">
          <p>
            <Code>onSuccess</Code> receives this object. <Code>looksReal</Code> and{" "}
            <Code>looksLive</Code> are from 0 to 1. A pass means both are at
            least 0.5, and the person completed each step.
          </p>
          <CodeBlock>{RESULT}</CodeBlock>
          <p>
            <Code>selfieDataUrl</Code> is the live photo taken before the last
            hold. Send this object from your server. A browser request from the
            check would expose any secret, and your API may not allow that
            origin.
          </p>
        </Section>

        <Section title="What the person does">
          <ol className="list-decimal space-y-2 pl-5">
            <li>Look straight at the camera.</li>
            <li>Blink once.</li>
            <li>Turn their head left, then right.</li>
            <li>Hold still.</li>
          </ol>
          <p>
            A still photo held up to the camera should not pass. The saved
            photo is taken before the hold, so a different face on the last
            step does not pass either. A video of a face, played on another
            phone, can still get through.
          </p>
        </Section>

        <Section title="On a phone">
          <p>
            On a narrow screen the check opens in its own window, so the camera
            can start, and the result is posted back to your page. Your page
            stays where it is. If the browser blocks that window,{" "}
            <Code>onError</Code> asks the person to allow pop-ups.
          </p>
        </Section>

        <Section title="Host the files yourself">
          <p>
            The script above uses the public preview. To serve the check from
            your own site, host the static files and pass <Code>endpoint</Code>{" "}
            with that site’s address, without a trailing slash. The face models
            stay with those files.
          </p>
          <CodeBlock>{`var check = new Witness({
  referenceId: "user_123",
  endpoint: "https://checks.example.com"
});
check.open();`}</CodeBlock>
        </Section>
      </main>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-12">
      <h2 className="font-heading text-2xl tracking-tight">{title}</h2>
      <div className="mt-4 space-y-4 text-base leading-7 text-muted-foreground">{children}</div>
    </section>
  );
}

function Field({ name, text }: { name: string; text: string }) {
  return (
    <p>
      <Code>{name}</Code> {text}
    </p>
  );
}

function Code({ children }: { children: string }) {
  return <code className="text-foreground">{children}</code>;
}

function CodeBlock({ children }: { children: string }) {
  return (
    <pre className="overflow-x-auto rounded-2xl bg-[#1c1915] p-4 text-xs leading-5 text-[#f6f3ec]">
      {children}
    </pre>
  );
}
