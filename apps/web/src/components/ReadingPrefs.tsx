"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { NotePrefs } from "@syla/core";
import { Card } from "@/components/ui";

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
    title: "Show the precise statement",
    detail:
      "Adds the rigorous version underneath each plain explanation. Useful when the exam wants the exact wording.",
  },
  {
    key: "cram" as const,
    title: "Cram mode",
    detail:
      "Hides everything not marked must-know. Nothing is deleted; it comes straight back when you turn this off.",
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
      <Card padded={false}>
        <div className="divide-y divide-[var(--color-line-soft)]">
          {OPTIONS.map((o) => (
            <label
              key={o.key}
              className="flex cursor-pointer items-start gap-4 px-5 py-4"
              htmlFor={`pref-${o.key}`}
            >
              <div className="min-w-0 flex-1">
                <span className="block text-[14px] font-medium text-ink">{o.title}</span>
                <span className="mt-0.5 block text-[13px] leading-relaxed text-ink-soft">
                  {o.detail}
                </span>
              </div>
              {/* A real checkbox, styled. A div with a click handler is not
                  reachable by keyboard and not announced as a control. */}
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
      </Card>

      {error && <p className="mt-2 text-[12.5px] text-red-700">{error}</p>}

      <p className="mt-3 text-[12.5px] leading-relaxed text-ink-faint">
        Both layers are already written into every note, so these take effect immediately and never
        cost a regeneration.
      </p>
    </>
  );
}
