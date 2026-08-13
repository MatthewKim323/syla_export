"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Loader2 } from "lucide-react";
import type { AssistantConnection } from "@/lib/queries";

/**
 * Disconnect an assistant a student previously approved.
 *
 * The connect half of this file moved to `ConnectorSetup`, which shows the same
 * URL alongside per-client instructions. What used to live here is worth
 * keeping: there is deliberately no secret in the URL a student copies. An
 * earlier connection URL carried one, which meant pasting it into a chat, a
 * screenshot, or a support thread handed over their entire corpus.
 */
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
