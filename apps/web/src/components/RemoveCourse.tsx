"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";

export function RemoveCourse({ courseId, label }: { courseId: string; label: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/courses/${courseId}`, { method: "DELETE" });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(body.error ?? `HTTP ${res.status}`);
      setBusy(false);
      return;
    }
    router.push("/courses");
    router.refresh();
  }

  if (!confirming) {
    return (
      <button
        onClick={() => setConfirming(true)}
        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-faint transition hover:text-red-700"
      >
        <Trash2 size={13} /> Remove this course
      </button>
    );
  }

  return (
    <div className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4">
      <p className="text-[13.5px] leading-relaxed text-red-900">
        Remove <span className="font-medium">{label}</span> and everything Syla built from it:
        materials, assignments, announcements, and indexed text. Your Canvas course is untouched,
        and you can reconnect it later.
      </p>
      <div className="mt-3 flex items-center gap-2">
        <button
          onClick={remove}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-3.5 py-1.5 text-[13px] font-medium text-white transition hover:bg-red-700 disabled:opacity-60"
        >
          {busy && <Loader2 size={13} className="animate-spin" />}
          {busy ? "Removing..." : "Remove course"}
        </button>
        <button
          onClick={() => setConfirming(false)}
          disabled={busy}
          className="rounded-full border border-line bg-white px-3.5 py-1.5 text-[13px] font-medium text-ink transition hover:bg-sidebar"
        >
          Cancel
        </button>
      </div>
      {error && <p className="mt-2 text-[13px] text-red-800">{error}</p>}
    </div>
  );
}
