"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

/**
 * Delete the account.
 *
 * Guarded by typing the word rather than by a second button, because the
 * consequence is not recoverable and a confirm dialog is muscle memory. The
 * cost of typing six letters is the point.
 *
 * Says what actually goes, in the order a student would care about. "Everything
 * associated with your account" is the phrasing of someone who does not want
 * you to read it.
 */
export function DeleteAccount({ email }: { email: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/me", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirm: "DELETE" }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(body.detail ?? body.error ?? `HTTP ${res.status}`);
      setBusy(false);
      return;
    }
    // The session outlives the rows it pointed at, so clear it here rather than
    // leaving the browser holding a cookie for an account that no longer exists.
    await createClient().auth.signOut();
    router.push("/login");
    router.refresh();
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="text-[13px] font-medium text-ink-faint transition hover:text-red-700"
      >
        Delete my account
      </button>
    );
  }

  return (
    <div className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4">
      <div className="flex items-start gap-2.5">
        <AlertTriangle size={16} className="mt-0.5 shrink-0 text-red-700" />
        <div className="min-w-0">
          <p className="text-[13.5px] font-medium text-red-900">
            Delete {email} and everything Syla built from your courses.
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-[13px] leading-relaxed text-red-900">
            <li>Every course, its materials, assignments, and announcements</li>
            <li>All indexed text and the files Syla stored</li>
            <li>Every connected browser and assistant</li>
          </ul>
          <p className="mt-2 text-[13px] leading-relaxed text-red-900">
            Your Canvas account is untouched. This cannot be undone.
          </p>

          <label className="mt-3 block text-[13px] text-red-900">
            Type <span className="font-mono font-semibold">DELETE</span> to confirm
          </label>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            className="mt-1.5 w-40 rounded-xl border border-red-300 bg-white px-3 py-1.5 font-mono text-[13px] text-ink outline-none focus:border-red-500"
          />

          <div className="mt-3 flex items-center gap-2">
            <button
              onClick={remove}
              disabled={busy || typed !== "DELETE"}
              className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-3.5 py-1.5 text-[13px] font-medium text-white transition hover:bg-red-700 disabled:opacity-40"
            >
              {busy && <Loader2 size={13} className="animate-spin" />}
              {busy ? "Deleting..." : "Delete everything"}
            </button>
            <button
              onClick={() => {
                setOpen(false);
                setTyped("");
              }}
              disabled={busy}
              className="rounded-full border border-line bg-white px-3.5 py-1.5 text-[13px] font-medium text-ink transition hover:bg-sidebar"
            >
              Cancel
            </button>
          </div>
          {error && <p className="mt-2 text-[13px] text-red-800">{error}</p>}
        </div>
      </div>
    </div>
  );
}
