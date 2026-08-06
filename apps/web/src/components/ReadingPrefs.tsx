"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { NotePrefs } from "@syla/core";

/**
 * How this student wants lecture notes written out.
 *
 * These already existed in the schema, were already applied at render, and had
 * no home outside the reader's own controls. A preference nobody can find is a
 * preference nobody sets.
 *
 * Every layer is in the document already, so changing one of these is a class
 * swap rather than a regeneration: instant, and costing nothing. That is worth
 * saying on the page, because a student who thinks "more detail" means a
 * thirty-second wait and another bill will never touch it.
 */

const OPTIONS = [
  {
    key: "formal" as const,
    title: "Precise statements",
    detail: "Include rigorous wording beneath plain explanations.",
  },
  {
    key: "cram" as const,
    title: "Cram mode",
    detail: "Show only material marked must-know.",
  },
];

export function ReadingPrefs({ initial }: { initial: NotePrefs }) {
  const router = useRouter();
  const [prefs, setPrefs] = useState({
    formal: initial.formal,
    cram: initial.depth === "cram",
  });
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function toggle(key: "formal" | "cram") {
    const next = { ...prefs, [key]: !prefs[key] };
    // Optimistic: the control is the feedback, and waiting on a round trip to
    // move a switch reads as a broken switch.
    setPrefs(next);
    setError(null);

    start(async () => {
      const res = await fetch("/api/prefs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          key === "formal" ? { formal: next.formal } : { depth: next.cram ? "cram" : "full" }
        ),
      });
      if (!res.ok) {
        setPrefs(prefs);
        setError("That did not save. Try again.");
        return;
      }
      router.refresh();
    });
  }

  return (
    <>
      <div className="divide-y divide-[var(--color-line-soft)] border-y border-line-soft">
        {OPTIONS.map((o) => (
          <label
            key={o.key}
            className="flex cursor-pointer items-start gap-4 py-3"
            htmlFor={`pref-${o.key}`}
          >
            <div className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-medium text-ink">{o.title}</span>
              <span className="mt-0.5 block text-[12.5px] text-ink-soft">{o.detail}</span>
            </div>
            <input
              id={`pref-${o.key}`}
              type="checkbox"
              checked={prefs[o.key]}
              onChange={() => toggle(o.key)}
              disabled={pending}
              className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
            />
          </label>
        ))}
      </div>

      {error && <p className="mt-2 text-[12.5px] text-bad">{error}</p>}
    </>
  );
}
