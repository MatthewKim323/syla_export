"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";

/**
 * Turn sync alerts back on, for somebody who clicked unsubscribe by mistake.
 *
 * A button rather than a link, because this changes something and a link that
 * changes something is a link a mail scanner can press on the reader's behalf.
 * Same token, opposite verb.
 */
export function ResumeAlerts({ token }: { token: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");

  async function resume() {
    setState("busy");
    const response = await fetch(`/api/unsubscribe?token=${encodeURIComponent(token)}`, {
      method: "PUT",
    });
    setState(response.ok ? "done" : "error");
  }

  if (state === "done") {
    return (
      <p className="flex items-center gap-2 text-[14px] text-good">
        <Check size={14} /> Sync alerts are back on.
      </p>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={resume}
        disabled={state === "busy"}
        className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-card px-4 text-[13.5px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-60"
      >
        {state === "busy" && <Loader2 size={13} className="animate-spin" />}
        Actually, keep them on
      </button>
      {state === "error" && (
        <p className="mt-2 text-[13px] text-bad">That did not work. Try Settings instead.</p>
      )}
    </div>
  );
}
