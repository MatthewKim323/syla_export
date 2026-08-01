"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Loader2, Puzzle, RefreshCw } from "lucide-react";

type CodeState =
  | { kind: "loading" }
  | { kind: "ready"; code: string; expiresAt: string }
  | { kind: "error"; message: string };

export default function ConnectPage() {
  const [state, setState] = useState<CodeState>({ kind: "loading" });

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

  useEffect(() => {
    void mint();
  }, [mint]);

  return (
    <div className="aurora min-h-dvh">
      <main className="mx-auto max-w-xl px-6 pb-24 pt-12">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-[13px] text-ink-soft transition hover:text-ink"
        >
          <ArrowLeft size={14} /> Back
        </Link>

        <div className="label-mono mb-3 mt-6">Step 1 of 2</div>
        <h1 className="text-[32px] font-medium leading-tight tracking-[-0.02em]">
          Connect this browser
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">
          Syla reads Canvas through the session you already have, in your own browser. That is why
          it needs an extension, and why it never asks for your Canvas password.
        </p>

        <div className="card mt-7 p-6">
          <div className="flex items-center gap-2 text-ink-soft">
            <Puzzle size={15} />
            <span className="label-mono">Pairing code</span>
          </div>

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
          ) : (
            <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-800">
              Could not create a code: {state.message}
            </p>
          )}

          <button
            onClick={mint}
            className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-line px-3.5 py-1.5 text-[13px] font-medium text-ink transition hover:bg-sidebar"
          >
            <RefreshCw size={13} /> New code
          </button>
        </div>

        <div className="label-mono mb-3 mt-9">In Chrome</div>
        <ol className="card divide-y divide-[var(--color-line-soft)] p-1">
          {[
            "Open chrome://extensions and turn on Developer mode",
            "Click Load unpacked and select the apps/extension folder",
            "Click the Syla icon and enter the code above",
            "Open a tab where you are signed in to Canvas",
          ].map((step, i) => (
            <li key={i} className="flex items-start gap-3 px-4 py-3.5">
              <span className="mt-px grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent-ink">
                {i + 1}
              </span>
              <span className="text-[14px] leading-relaxed text-ink-soft">{step}</span>
            </li>
          ))}
        </ol>

        <div className="mt-4 flex items-start gap-3 rounded-2xl border border-line bg-sidebar px-5 py-4">
          <Check size={16} className="mt-0.5 shrink-0 text-accent" />
          <p className="text-[13px] leading-relaxed text-ink-soft">
            You can disconnect this browser at any time, from the extension or from Syla. Sync only
            runs while Chrome is open and your Canvas session is still valid.
          </p>
        </div>
      </main>
    </div>
  );
}
