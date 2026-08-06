"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

export function TermConfirmationForm({
  termId,
  initialEnd = "",
}: {
  termId: string;
  initialEnd?: string;
}) {
  const router = useRouter();
  const [endsOn, setEndsOn] = useState(initialEnd);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!endsOn) return setError("Choose the last day of your term.");
    setBusy(true);
    setError(null);
    const response = await fetch("/api/me/term", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ termId, endsOn }),
    });
    if (!response.ok) {
      setBusy(false);
      setError("Choose a future date within the next year.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-end gap-2.5">
      <label className="block">
        <span className="block text-[12px] font-medium text-ink-soft">Last day</span>
        <input
          type="date"
          value={endsOn}
          onChange={(event) => setEndsOn(event.target.value)}
          className="mt-1 h-9 rounded-md border border-line bg-field px-3 text-[13px] text-ink outline-none focus:border-accent"
        />
      </label>
      <button
        type="button"
        onClick={save}
        disabled={busy}
        className="inline-flex h-9 items-center gap-1.5 rounded-md bg-accent px-3 text-[12.5px] font-medium text-on-accent transition hover:bg-accent-ink disabled:opacity-60"
      >
        {busy && <Loader2 size={12} className="animate-spin" />}
        {busy ? "Saving" : "Confirm term"}
      </button>
      {error && <span className="w-full text-[12px] text-bad">{error}</span>}
    </div>
  );
}

