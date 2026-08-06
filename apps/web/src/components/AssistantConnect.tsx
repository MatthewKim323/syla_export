"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Copy, Loader2 } from "lucide-react";
import type { AssistantConnection } from "@/lib/queries";

/**
 * Connect an assistant, and disconnect one.
 *
 * The student copies one URL. Everything else, registration, the consent
 * screen, tokens, is discovered by the client from that URL: it fetches the
 * protected-resource metadata named in Syla's 401, follows it to the
 * authorization server, registers itself, and sends them here to approve.
 *
 * There is deliberately no secret in what they copy. The old connection URL
 * carried one, which meant pasting it into a chat, a screenshot, or a support
 * thread handed over a student's entire corpus.
 */
export function AssistantConnect({ mcpUrl }: { mcpUrl: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(mcpUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 truncate rounded-md border border-line bg-sidebar px-3 py-2 font-mono text-[12.5px] text-ink">
        {mcpUrl}
      </code>
      <button
        onClick={copy}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-accent px-3.5 text-[13px] font-medium text-on-accent transition hover:bg-accent-ink"
      >
        {copied ? <Check size={13} /> : <Copy size={13} />}
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

export function AssistantDisconnect({ connection }: { connection: AssistantConnection }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function disconnect() {
    setBusy(true);
    setError(false);
    const response = await fetch(`/api/oauth/connections/${connection.clientId}`, {
      method: "DELETE",
    });
    if (!response.ok) {
      setBusy(false);
      setError(true);
      return;
    }
    router.refresh();
  }

  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-[30px] shrink-0 items-center gap-1.5 rounded-full border border-line bg-card px-3 text-[12.5px] font-medium text-ink transition hover:bg-surface-2"
      >
        Manage <ChevronDown size={12} />
      </button>
      {open && (
        <div className="absolute right-0 top-9 z-20 w-44 rounded-md border border-line bg-card p-1 shadow-lift">
          <p className="truncate px-2.5 py-1.5 text-[11.5px] text-ink-faint">{connection.name}</p>
          <button
            type="button"
            onClick={disconnect}
            disabled={busy}
            className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-[12.5px] font-medium text-bad transition hover:bg-bad-soft disabled:opacity-60"
          >
            {busy && <Loader2 size={12} className="animate-spin" />}
            {busy ? "Disconnecting" : "Disconnect"}
          </button>
          {error && <p className="px-2.5 py-1.5 text-[11.5px] text-bad">Could not disconnect</p>}
        </div>
      )}
    </div>
  );
}
