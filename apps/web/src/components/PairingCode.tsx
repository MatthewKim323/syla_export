"use client";

import { useCallback, useState } from "react";
import { ChevronDown, Loader2, RefreshCw } from "lucide-react";

/**
 * The pairing-code fallback.
 *
 * Extracted so the rest of /connect can be a server component that reads what
 * the account has actually done. This is the only part of the page that needs
 * state, and it is the path almost nobody takes: the extension normally opens a
 * tab and claims the token itself.
 *
 * No code is minted on load. The page this replaced requested one before the
 * student had installed anything, so most codes expired unused and the first
 * thing on screen was a spinner for a fallback nobody needed.
 */
type CodeState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; code: string; expiresAt: string }
  | { kind: "error"; message: string };


export function PairingCode() {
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

  return (
    <details className="group mt-4">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[13px] font-medium text-ink-soft transition hover:text-ink">
        <ChevronDown size={13} className="transition group-open:rotate-180" />
        The tab did not open
      </summary>
      <div className="card mt-3 p-5">
        <p className="text-[13.5px] leading-relaxed text-ink-soft">
          Some Chrome setups block an extension from opening a tab. Generate a code here and type it
          into the extension instead.
        </p>

        {state.kind === "ready" ? (
          <>
            <div className="mt-4 font-mono text-[38px] font-medium leading-none tracking-[0.14em] tabular-nums text-ink">
              {state.code}
            </div>
            <p className="mt-3 text-[13px] text-ink-soft">Expires in 10 minutes, and works once.</p>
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
  );
}
