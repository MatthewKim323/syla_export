"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Loader2, RotateCcw, SearchX } from "lucide-react";
import type { StudyProfile } from "@syla/core";

/**
 * What Syla noticed, shown to the person it noticed it about.
 *
 * This exists because the feature is only defensible if the student can read
 * every word of it. A memory a product keeps but will not show you is
 * surveillance with better branding, so the rule here is that this page renders
 * the same sentences the assistant receives, verbatim, rather than a friendlier
 * paraphrase of them.
 */
export function StudyMemory({ profile }: { profile: StudyProfile }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function forget() {
    setBusy(true);
    await fetch("/api/me/memory", { method: "DELETE" }).catch(() => {});
    setBusy(false);
    router.refresh();
  }

  if (!profile.totalQuestions) {
    return (
      <div className="card px-5 py-4">
        <p className="text-[13.5px] leading-relaxed text-ink-soft">
          Nothing yet. Once you ask your assistant about a class, Syla notices which topics you
          come back to on different days, so it can stop explaining something the same way twice.
          It never records your answers, only your questions.
        </p>
      </div>
    );
  }

  const rows = [
    ...profile.gaps.slice(0, 3).map((f) => ({ f, gap: true })),
    ...profile.focuses.filter((f) => !f.unanswered).slice(0, 5).map((f) => ({ f, gap: false })),
  ];

  return (
    <div>
      {profile.headline && (
        <p className="mb-3 text-[14px] text-ink-soft">{profile.headline}</p>
      )}

      <div className="card divide-y divide-[var(--color-line-soft)] p-1">
        <AnimatePresence initial={false}>
          {rows.map(({ f, gap }, i) => (
            <motion.div
              key={`${f.courseCode}-${f.label}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, delay: i * 0.035, ease: [0.22, 1, 0.36, 1] }}
              className="flex items-start gap-3 px-4 py-3.5"
            >
              <span
                className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[10px] ${
                  gap ? "bg-amber-100 text-amber-900" : "bg-accent-soft text-accent-ink"
                }`}
              >
                {gap ? <SearchX size={14} /> : <RotateCcw size={14} />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[14px] leading-snug text-ink">{f.label}</div>
                <div className="mt-0.5 text-[12.5px] leading-relaxed text-ink-faint">
                  {gap
                    ? `Asked on ${f.occasions} separate days, and your materials do not cover it.`
                    : `You came back to this on ${f.occasions} separate days.`}
                </div>
                {f.variants.length > 0 && (
                  <div className="mt-1 text-[12px] leading-relaxed text-ink-faint">
                    Also asked: {f.variants.slice(0, 2).map((v) => `"${v}"`).join(", ")}
                  </div>
                )}
              </div>
              {f.courseCode && <span className="label-mono shrink-0 pt-0.5">{f.courseCode}</span>}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <div className="mt-3 flex items-center justify-between gap-4 px-1">
        <p className="text-[12.5px] leading-relaxed text-ink-faint">
          {profile.totalQuestions} questions over {profile.activeDays} days. Syla keeps 90 days and
          never records your answers or your grades, only what you asked.
        </p>
        <button
          onClick={forget}
          disabled={busy}
          className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-ink-faint transition hover:text-red-700 disabled:opacity-40"
        >
          {busy && <Loader2 size={13} className="animate-spin" />}
          {busy ? "Forgetting..." : "Forget all of this"}
        </button>
      </div>
    </div>
  );
}
