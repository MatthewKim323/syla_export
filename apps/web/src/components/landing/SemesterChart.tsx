import { TriangleAlert } from "lucide-react";

/**
 * Cross-course pressure, over a fortnight.
 *
 * The one thing Syla can do that no single-class tool can. Each course's own
 * page looks reasonable; the week that ruins a student is the one where three
 * reasonable courses overlap, and nobody sees it because nobody is looking at
 * all three at once.
 *
 * **Bars are weight, not points.** This is the whole idea in
 * `packages/core/src/workload.ts` and it is what makes the chart honest. A
 * statistics course graded out of 540 points across twelve items and an
 * economics course graded out of 40 across two are not on the same scale: a
 * 20-point economics midterm is half that course's grade and a 20-point
 * statistics lab is under four percent. A chart drawn from raw points calls
 * those two bars the same height and is worse than no chart, because it is
 * confidently wrong about the only question being asked.
 *
 * The quiet window is on the chart deliberately, and `WorkloadPanel` in the
 * product does the same thing. Naming the bad week without naming when to
 * prepare for it is an anxiety generator rather than a planner.
 */

interface Item {
  course: "ECON 101" | "STAT 201" | "CS 210";
  title: string;
  /** Share of that course's total grade. The only comparable unit. */
  weight: number;
}

const COURSE_HUE: Record<Item["course"], string> = {
  "ECON 101": "var(--color-azure-deep)",
  "STAT 201": "var(--color-cyan-deep)",
  "CS 210": "var(--color-sky-deep)",
};

/** Fourteen days. Index is days from today. */
const DAYS: { label: string; date: string; items: Item[] }[] = [
  { label: "M", date: "4", items: [] },
  { label: "T", date: "5", items: [{ course: "STAT 201", title: "Lab 6", weight: 4 }] },
  { label: "W", date: "6", items: [] },
  { label: "T", date: "7", items: [{ course: "CS 210", title: "Section quiz", weight: 3 }] },
  { label: "F", date: "8", items: [{ course: "STAT 201", title: "Homework 5", weight: 6 }] },
  { label: "S", date: "9", items: [] },
  { label: "S", date: "10", items: [] },
  { label: "M", date: "11", items: [{ course: "CS 210", title: "Project milestone", weight: 15 }] },
  {
    label: "T",
    date: "12",
    items: [
      { course: "ECON 101", title: "Midterm 2", weight: 30 },
      { course: "STAT 201", title: "Homework 6", weight: 6 },
    ],
  },
  {
    label: "W",
    date: "13",
    items: [{ course: "CS 210", title: "Lab writeup", weight: 8 }],
  },
  { label: "T", date: "14", items: [] },
  { label: "F", date: "15", items: [{ course: "STAT 201", title: "Lab 7", weight: 4 }] },
  { label: "S", date: "16", items: [] },
  { label: "S", date: "17", items: [] },
];

/** The tallest column, so the chart scales to its own data. */
const PEAK = Math.max(...DAYS.map((d) => d.items.reduce((n, i) => n + i.weight, 0)));

/** Days 11 to 13, the pile-up. Held here so the band and the callout agree. */
const COLLISION = new Set(["11", "12", "13"]);

export function SemesterChart() {
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-line-soft)] px-5 py-3.5">
        <span className="label-mono">Next 14 days · 3 classes</span>
        <div className="flex flex-wrap items-center gap-3.5">
          {(Object.keys(COURSE_HUE) as Item["course"][]).map((c) => (
            <span key={c} className="inline-flex items-center gap-1.5 text-[11.5px] text-ink-soft">
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ background: COURSE_HUE[c] }}
              />
              {c}
            </span>
          ))}
        </div>
      </div>

      <div className="px-3 pb-2 pt-7 sm:px-5">
        {/* The columns. Height is share-of-grade, stacked by course. */}
        <div className="flex h-[168px] items-end gap-1 sm:gap-1.5">
          {DAYS.map((d) => {
            const total = d.items.reduce((n, i) => n + i.weight, 0);
            const hot = COLLISION.has(d.date);
            return (
              <div
                key={d.date}
                className={
                  "flex h-full flex-1 flex-col justify-end rounded-md pb-1 transition " +
                  (hot ? "bg-[var(--color-line-faint)]" : "")
                }
              >
                {total > 0 && (
                  <div
                    className="mx-auto flex w-full max-w-[34px] flex-col-reverse overflow-hidden rounded-[5px]"
                    style={{ height: `${(total / PEAK) * 100}%` }}
                    title={d.items.map((i) => `${i.course} · ${i.title}`).join("  ·  ")}
                  >
                    {d.items.map((i) => (
                      <div
                        key={i.title}
                        style={{
                          background: COURSE_HUE[i.course],
                          flexGrow: i.weight,
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* The axis */}
        <div className="mt-2 flex gap-1 border-t border-[var(--color-line-soft)] pt-2 sm:gap-1.5">
          {DAYS.map((d) => {
            const hot = COLLISION.has(d.date);
            return (
              <div key={d.date} className="flex-1 text-center">
                <div
                  className={
                    "font-mono text-[10px] tabular-nums " +
                    (hot ? "text-ink" : "text-ink-quiet")
                  }
                >
                  {d.date}
                </div>
                <div className="font-mono text-[9px] uppercase text-ink-quiet">{d.label}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* What the chart means, in a sentence Syla actually writes. */}
      <div className="grid gap-px bg-[var(--color-line-soft)] sm:grid-cols-2">
        <div className="bg-card px-5 py-4">
          <div className="flex items-start gap-2.5">
            <TriangleAlert size={14} className="mt-0.5 shrink-0 text-warn" />
            <div>
              <p className="text-[13.5px] font-medium leading-snug text-ink">
                Three courses land inside 48 hours, and one of them is 30% of ECON.
              </p>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">
                Each class looks fine on its own page. This is the week nobody sees coming.
              </p>
            </div>
          </div>
        </div>
        <div className="bg-card px-5 py-4">
          <p className="text-[13.5px] font-medium leading-snug text-ink">
            Your last quiet stretch is the 5th to the 7th.
          </p>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">
            Naming the bad week without naming when to prepare for it is just anxiety.
          </p>
        </div>
      </div>
    </div>
  );
}
