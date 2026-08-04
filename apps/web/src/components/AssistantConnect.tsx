"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Loader2 } from "lucide-react";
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
export function AssistantConnect({
  mcpUrl,
  connections,
}: {
  mcpUrl: string;
  connections: AssistantConnection[];
}) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  async function copy() {
    await navigator.clipboard.writeText(mcpUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function disconnect(clientId: string) {
    setBusy(clientId);
    await fetch(`/api/oauth/connections/${clientId}`, { method: "DELETE" });
    setBusy(null);
    router.refresh();
  }

  return (
    <>
      <div className="card p-5">
        <div className="label-mono mb-2.5">Connection URL</div>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-xl border border-line bg-sidebar px-3 py-2 font-mono text-[12.5px] text-ink">
            {mcpUrl}
          </code>
          <button
            onClick={copy}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-accent px-3.5 py-2 text-[13px] font-medium text-on-accent transition hover:bg-accent-ink"
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <p className="mt-3 text-[13px] leading-relaxed text-ink-soft">
          In ChatGPT or Claude, add a custom connector and paste this. It will send you back here to
          approve before anything is shared. There is no secret in this URL, so it is safe to paste
          anywhere you would paste a website address.
        </p>
      </div>

      {connections.length > 0 && (
        <div className="card mt-3 divide-y divide-[var(--color-line-soft)] p-1">
          {connections.map((c) => (
            <div key={c.clientId} className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[14px] font-medium text-ink">{c.name}</div>
                <div className="text-[13px] text-ink-soft">
                  {c.lastUsedAt
                    ? `Last used ${new Date(c.lastUsedAt).toLocaleDateString()}`
                    : "Connected, not used yet"}
                </div>
              </div>
              <button
                onClick={() => disconnect(c.clientId)}
                disabled={busy === c.clientId}
                className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-ink-faint transition hover:text-bad disabled:opacity-60"
              >
                {busy === c.clientId && <Loader2 size={12} className="animate-spin" />}
                Disconnect
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
