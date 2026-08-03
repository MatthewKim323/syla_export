import { CourseCardsSkeleton, LoadingShell, Skeleton, TitleSkeleton } from "@/components/Skeleton";

/**
 * Semester shell.
 *
 * The heading is the term name and the subtitle carries a sync timestamp, so
 * both are ghosts. Everything else here is fixed copy and renders for real: the
 * eyebrow and every section heading. Clicking Semester lands on something
 * recognisably the semester page before a row comes back from Postgres.
 *
 * Kept in step with page.tsx. A shell describing an older version of the page
 * is a worse lie than a grey box, and this one drifted once already: it was
 * still ghosting three stat cards after they moved to Health.
 */
export default function Loading() {
  return (
    <LoadingShell>
      <div className="mx-auto max-w-[74rem] px-8 py-10">
        <div className="label-mono mb-3">Semester</div>
        <TitleSkeleton width="w-64" />
        <Skeleton className="mt-3.5 h-[15px] w-96 max-w-full" />

        <div className="label-mono mb-3 mt-10">Next 14 days</div>
        <div className="card p-1">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="flex gap-3 border-b border-line-soft last:border-0">
              <div className="w-[74px] shrink-0 py-3 pl-4">
                <Skeleton className="h-[13px] w-8" />
                <Skeleton className="mt-1.5 h-[12px] w-10" />
              </div>
              <div className="min-w-0 flex-1 py-1.5">
                {Array.from({ length: i === 1 ? 2 : 1 }, (_, j) => (
                  <div key={j} className="flex items-center gap-2.5 px-4 py-2.5">
                    <Skeleton className="h-1.5 w-1.5 rounded-full" />
                    <Skeleton className="h-[12.5px] w-[70px] shrink-0" />
                    <Skeleton className="h-[14px] w-48" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="label-mono mb-3 mt-10">What changed</div>
        <Skeleton className="mb-3 h-[14px] w-64" />
        <div className="card divide-y divide-[var(--color-line-soft)] p-1">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="flex items-start gap-3 px-4 py-3.5">
              <Skeleton className="mt-0.5 h-7 w-7 shrink-0 rounded-[10px]" />
              <div className="min-w-0 flex-1">
                <Skeleton className="h-[14px] w-3/4" />
              </div>
              <Skeleton className="h-[11px] w-16 shrink-0" />
            </div>
          ))}
        </div>

        <div className="label-mono mb-3 mt-10">Classes</div>
        <CourseCardsSkeleton />
      </div>
    </LoadingShell>
  );
}
