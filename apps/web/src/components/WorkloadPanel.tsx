import { CalendarClock, Coffee, TriangleAlert } from "lucide-react";
import type { WorkloadAnalysis } from "@syla/core";

/**
 * Cross-course pressure.
 *
 * Shows collisions before anything else, because that is the finding no other
 * tool can produce: each course's own page looks reasonable, and the week that
 * ruins a student is the one where three reasonable courses overlap.
 *
 * A quiet window is shown alongside on purpose. Naming the bad week without
 * naming when to prepare for it is an anxiety generator, not a planner.
 */

const SEVERITY: Record<string, { chip: string; label: string }> = {
  severe: { chip: "bg-red-100 text-red-900", label: "Heavy" },
  heavy: { chip: "bg-amber-100 text-amber-900", label: "Busy" },
  watch: { chip: "bg-accent-soft text-accent-ink", label: "Watch" },
};

function day(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

export function WorkloadPanel({ analysis }: { analysis: WorkloadAnalysis }) {
  const { collisions, quietWindows, nextDeadline, openItems } = analysis;

  if (!openItems) {
    return (
      <div className="card px-5 py-4 text-[13.5px] text-ink-soft">
        Nothing open across your courses. Either you are done, or Canvas has no dated work left.
      </div>
    );
  }

  const quiet = quietWindows[0];

  return (
    <div className="space-y-3">
      {collisions.slice(0, 2).map((c) => {
        const style = SEVERITY[c.severity] ?? SEVERITY.watch;
        return (
          <div key={c.start} className="card p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <TriangleAlert size={15} className="shrink-0 text-amber-700" />
                <span className="text-[14px] font-medium leading-snug text-ink">{c.headline}</span>
              </div>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${style.chip}`}>
                {style.label}
              </span>
            </div>

            <div className="rule-fade my-3.5" />

            <div className="space-y-1.5">
              {c.items.map((i) => (
                <div key={i.id} className="flex items-baseline justify-between gap-3 text-[13px]">
                  <span className="min-w-0 truncate text-ink">
                    <span className="label-mono mr-2">{i.courseCode}</span>
                    {i.title}
                  </span>
                  <span className="shrink-0 text-ink-soft">{day(i.dueAt)}</span>
                </div>
              ))}
            </div>
          </div>
        );
      })}

      {!collisions.length && nextDeadline && (
        <div className="card flex items-center gap-3 px-5 py-4">
          <CalendarClock size={15} className="shrink-0 text-ink-faint" />
          <span className="text-[13.5px] text-ink-soft">
            No clashes ahead. Next is{" "}
            <span className="text-ink">{nextDeadline.title}</span>
            {nextDeadline.courseCode && ` (${nextDeadline.courseCode})`}, due {day(nextDeadline.dueAt)}.
          </span>
        </div>
      )}

      {quiet && quiet.days >= 4 && (
        <div className="flex items-start gap-3 rounded-2xl border border-line bg-sidebar px-5 py-3.5">
          <Coffee size={15} className="mt-0.5 shrink-0 text-accent" />
          <p className="text-[13px] leading-relaxed text-ink-soft">
            {quiet.days} clear days from {day(quiet.start)}. The cheapest time to start whatever comes
            after.
          </p>
        </div>
      )}
    </div>
  );
}
