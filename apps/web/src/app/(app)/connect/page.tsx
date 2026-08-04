"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  Loader2,
  MousePointerClick,
  Puzzle,
  RefreshCw,
} from "lucide-react";

/**
 * Getting a student from an account to a synced course.
 *
 * The page this replaced described the developer setup: enable Developer mode
 * in chrome://extensions, load unpacked, select the apps/extension folder.
 * Nobody outside this repository has that folder. It also led with the pairing
 * code, which is the fallback rather than the path: the extension opens a Syla
 * tab, the student approves, and the extension claims the token by polling. A
 * student following the old page in order would never have reached a synced
 * class.
 *
 * The install link is configuration because it does not exist until the Chrome
 * Web Store approves the listing. Rather than hardcode a dead URL or invent a
 * download that is not hosted, the page states plainly which stage the beta is
 * at, and keeps the sideload path available for whoever is running it early.
 */

const EXTENSION_URL = process.env.NEXT_PUBLIC_EXTENSION_URL;

type CodeState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; code: string; expiresAt: string }
  | { kind: "error"; message: string };

function Step({
  n,
  title,
  icon: Icon,
  children,
}: {
  n: number;
  title: string;
  icon: React.ComponentType<{ size?: number }>;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-6">
      <div className="flex items-center gap-2.5">
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-accent text-[12px] font-semibold text-on-accent">
          {n}
        </span>
        <h2 className="flex items-center gap-2 text-[17px] font-medium tracking-[-0.01em] text-ink">
          <Icon size={15} />
          {title}
        </h2>
      </div>
      <div className="mt-3 pl-[34px]">{children}</div>
    </section>
  );
}

export default function ConnectPage() {
  const [state, setState] = useState<CodeState>({ kind: "idle" });

  const mint = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const res = await fetch("/api/devices/code", { method: "POST" });
      const body = await res.json();
      if (!res.ok) {
        setState({ kind: "error", message: body.error ?? `HTTP ${res.status}` });
        return;
      }
      setState({ kind: "ready", code: body.code, expiresAt: body.expiresAt });
    } catch (e) {
      setState({ kind: "error", message: (e as Error).message });
    }
  }, []);

  // No code is minted on load. The old page requested one before the student
  // had installed anything, so most codes expired unused and the first thing
  // on screen was a spinner for the fallback almost nobody needs.

  return (
    <div className="aurora min-h-dvh">
      <main className="mx-auto max-w-xl px-6 pb-24 pt-12">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-[13px] text-ink-soft transition hover:text-ink"
        >
          <ArrowLeft size={14} /> Back
        </Link>

        <div className="label-mono mb-3 mt-6">Set up</div>
        <h1 className="text-[32px] font-medium leading-tight tracking-[-0.02em]">
          Connect your classes
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">
          Syla reads Canvas through the session you already have, in your own browser. That is why
          it needs an extension, why it works at any school, and why it never asks for your Canvas
          password.
        </p>

        <Step n={1} title="Add the extension to Chrome" icon={Puzzle}>
          {EXTENSION_URL ? (
            <a
              href={EXTENSION_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-[13px] font-medium text-on-accent transition hover:bg-accent-ink"
            >
              <Puzzle size={13} /> Add Syla to Chrome
            </a>
          ) : (
            <div className="card px-5 py-4">
              <p className="text-[13.5px] leading-relaxed text-ink-soft">
                Syla is in a private beta and the Chrome listing is still in review. We will email
                you an install link at your account address as soon as it is live.
              </p>
              <details className="group mt-3">
                <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[13px] font-medium text-ink-soft transition hover:text-ink">
                  <ChevronDown
                    size={13}
                    className="transition group-open:rotate-180"
                  />
                  I have the extension folder already
                </summary>
                <ol className="mt-3 space-y-1.5 pl-1 text-[13px] leading-relaxed text-ink-faint">
                  <li>1. Open chrome://extensions and turn on Developer mode</li>
                  <li>2. Click Load unpacked and select the extension folder</li>
                  <li>3. Pin Syla so the icon stays in your toolbar</li>
                </ol>
              </details>
            </div>
          )}
        </Step>

        <Step n={2} title="Sign in from the extension" icon={MousePointerClick}>
          <p className="text-[14px] leading-relaxed text-ink-soft">
            Click the Syla icon in your toolbar, then <strong className="text-ink">Sign in to
            Syla</strong>. A Syla tab opens asking you to approve this browser. Approve it and the
            extension picks it up on its own, so you can close the tab.
          </p>

          <details className="group mt-4">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[13px] font-medium text-ink-soft transition hover:text-ink">
              <ChevronDown size={13} className="transition group-open:rotate-180" />
              The tab did not open
            </summary>
            <div className="card mt-3 p-5">
              <p className="text-[13.5px] leading-relaxed text-ink-soft">
                Some Chrome setups block an extension from opening a tab. Generate a code here and
                type it into the extension instead.
              </p>

              {state.kind === "ready" ? (
                <>
                  <div className="mt-4 font-mono text-[38px] font-medium leading-none tracking-[0.14em] tabular-nums text-ink">
                    {state.code}
                  </div>
                  <p className="mt-3 text-[13px] text-ink-soft">
                    Expires in 10 minutes, and works once.
                  </p>
                </>
              ) : state.kind === "loading" ? (
                <div className="mt-4 flex h-[38px] items-center">
                  <Loader2 size={20} className="animate-spin text-ink-faint" />
                </div>
              ) : state.kind === "error" ? (
                <p className="mt-4 rounded-xl border border-bad-line bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad">
                  Could not create a code: {state.message}
                </p>
              ) : null}

              <button
                onClick={mint}
                disabled={state.kind === "loading"}
                className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-line px-3.5 py-1.5 text-[13px] font-medium text-ink transition hover:bg-sidebar disabled:opacity-60"
              >
                <RefreshCw size={13} className={state.kind === "loading" ? "animate-spin" : ""} />
                {state.kind === "ready" ? "New code" : "Generate a code"}
              </button>
            </div>
          </details>
        </Step>

        <Step n={3} title="Pick your classes" icon={BookOpen}>
          <p className="text-[14px] leading-relaxed text-ink-soft">
            Open a Canvas tab and make sure you are signed in there. Click the Syla icon, then{" "}
            <strong className="text-ink">Choose which classes to sync</strong>. Canvas keeps every
            course you have ever taken, so this is where you say which ones are this term.
          </p>
          <p className="mt-2.5 text-[14px] leading-relaxed text-ink-soft">
            Syncing takes a few minutes the first time. You can close the popup while it runs.
          </p>
        </Step>

        <div className="mt-9 flex items-start gap-3 rounded-2xl border border-line bg-sidebar px-5 py-4">
          <Check size={16} className="mt-0.5 shrink-0 text-accent" />
          <p className="text-[13px] leading-relaxed text-ink-soft">
            You can disconnect this browser at any time, from the extension or from{" "}
            <Link href="/connections" className="text-accent-ink hover:text-accent">
              Connections
            </Link>
            . Sync only runs while Chrome is open and your Canvas session is still valid.
          </p>
        </div>
      </main>
    </div>
  );
}
