/**
 * What moved this week.
 *
 * Linear's changelog strip (dots on a horizontal rule, four columns, mono
 * dates) pointed at course changes instead of product releases. Their version
 * says "this company ships"; ours says "your semester moves under you, and
 * something is watching it".
 *
 * The sentences are the shape `packages/core/src/changes.ts` actually produces.
 * A `changes` row is a database fact: `assignment.due_at, "2026-05-01" ->
 * "2026-04-28"`. That file's whole job is turning it into "Problem Set 4 moved
 * three days earlier, now due Tuesday". No model is involved anywhere in that
 * path, which is why this feature costs nothing to run for every student on
 * every sync.
 *
 * Ordered by salience rather than by date, which is the other half of that
 * file. Twelve changes of equal weight is the same as no information: a student
 * scans it once, finds nothing actionable, and never opens it again.
 */

interface Change {
  headline: string;
  detail: string;
  when: string;
  /** The one that would have cost marks. Marked, and first. */
  urgent?: boolean;
}

const CHANGES: Change[] = [
  {
    headline: "Midterm 2 moved a week earlier",
    detail: "ECON 10A · now the 12th, was the 19th",
    when: "2 HRS AGO",
    urgent: true,
  },
  {
    headline: "Problem Set 4 got a new rubric",
    detail: "PSTAT 120A · submission format changed",
    when: "YESTERDAY",
  },
  {
    headline: "Lecture 12 slides posted",
    detail: "ECON 10A · 28 pages, indexed and noted",
    when: "2 DAYS AGO",
  },
  {
    headline: "Lab 5 grade released",
    detail: "CS 24 · 47 / 50",
    when: "4 DAYS AGO",
  },
];

export function ChangeTimeline() {
  return (
    <div>
      {/* The rule the dots sit on. Drawn once behind the row rather than per
          column, so the line is continuous through the gaps. */}
      <div className="relative">
        <div className="absolute left-0 right-0 top-[5px] hidden h-px bg-[var(--color-line)] sm:block" />
        <div className="grid gap-10 sm:grid-cols-2 sm:gap-6 lg:grid-cols-4">
          {CHANGES.map((c) => (
            <div key={c.headline} className="relative">
              <span
                className={
                  "relative z-10 mb-6 hidden h-[11px] w-[11px] rounded-full ring-4 ring-[var(--color-canvas)] sm:block " +
                  (c.urgent ? "bg-warn" : "bg-[var(--color-line)]")
                }
              />
              <h3 className="text-[14.5px] font-medium leading-snug text-ink">{c.headline}</h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">{c.detail}</p>
              <p className="label-fig mt-4">{c.when}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
