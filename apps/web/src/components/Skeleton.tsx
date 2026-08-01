/**
 * Ghost shell primitives.
 *
 * The rule these follow: anything the server has to look up gets a ghost,
 * anything already known at build time gets rendered for real. A page heading
 * that always reads "Classroom Brains" should never appear as a grey bar, and
 * the stat labels on the dashboard are always "Courses / Materials / Chunks
 * indexed" no matter what the numbers turn out to be.
 *
 * The point is that the destination is recognisable the instant it is clicked.
 * A screen of undifferentiated grey rectangles is a loading screen wearing a
 * skeleton costume, and it still feels like waiting.
 *
 * Ghost geometry has to match what replaces it. Mismatched heights make the
 * page jump when real data lands, which reads as slower than showing nothing.
 */

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`skeleton ${className}`} />;
}

/**
 * Wraps a whole loading.tsx.
 *
 * `role="status"` with a polite live region announces one "Loading" to a
 * screen reader instead of a stream of anonymous boxes, and every ghost inside
 * is aria-hidden so nothing else is read out.
 */
export function LoadingShell({ children }: { children: React.ReactNode }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">Loading</span>
      {children}
    </div>
  );
}

/** Page title, for routes where the heading is data (a term, a course code). */
export function TitleSkeleton({ width = "w-72" }: { width?: string }) {
  return <Skeleton className={`h-[40px] ${width} rounded-[10px]`} />;
}

/** Dashboard stat cards. Labels are static, so only the number is a ghost. */
export function StatCardsSkeleton({
  labels,
}: {
  labels: { label: string; icon: React.ComponentType<{ size?: number }> }[];
}) {
  return (
    <div className="mt-7 grid gap-3 sm:grid-cols-3">
      {labels.map((s) => (
        <div key={s.label} className="card p-5">
          <div className="flex items-center gap-2 text-ink-soft">
            <s.icon size={15} />
            <span className="label-mono">{s.label}</span>
          </div>
          <Skeleton className="mt-3 h-[36px] w-20 rounded-[10px]" />
        </div>
      ))}
    </div>
  );
}

/**
 * Course cards on the dashboard.
 *
 * Four is the deliberate default: it fills the fold at the common two-column
 * width without implying a count. Showing the real number would mean querying
 * for it, which is the wait this exists to hide.
 */
export function CourseCardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="card p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <Skeleton className="h-[15px] w-24" />
                <Skeleton className="h-[18px] w-20 rounded-full" />
              </div>
              <Skeleton className="mt-2 h-[13px] w-44" />
              <Skeleton className="mt-1.5 h-[13px] w-28" />
            </div>
          </div>
          <div className="rule-fade my-4" />
          <div className="flex items-center justify-between">
            <Skeleton className="h-[12px] w-24" />
            <Skeleton className="h-[13px] w-32" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Rows inside a bordered card list: courses, sources, devices. */
export function ListRowsSkeleton({
  count = 5,
  lines = 2,
  trailing = true,
}: {
  count?: number;
  lines?: number;
  trailing?: boolean;
}) {
  const widths = ["w-40", "w-64", "w-52"];
  return (
    <div className="card divide-y divide-[var(--color-line-soft)] p-1">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center justify-between gap-4 px-4 py-4">
          <div className="min-w-0 flex-1">
            {Array.from({ length: lines }, (_, line) => (
              <Skeleton
                key={line}
                className={`h-[13px] ${widths[line % widths.length]} ${line === 0 ? "" : "mt-2"}`}
              />
            ))}
          </div>
          {trailing && <Skeleton className="h-[13px] w-16 shrink-0" />}
        </div>
      ))}
    </div>
  );
}
