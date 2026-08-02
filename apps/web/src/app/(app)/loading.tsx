import { BookOpen, FileText, Layers } from "lucide-react";
import {
  CourseCardsSkeleton,
  LoadingShell,
  Skeleton,
  StatCardsSkeleton,
  TitleSkeleton,
} from "@/components/Skeleton";

/**
 * Dashboard shell.
 *
 * The heading is the term name and the subtitle carries a sync timestamp, so
 * both have to be ghosts. Everything else here is fixed copy and renders for
 * real: the eyebrow, all three stat labels, and the section heading. Clicking
 * Semester lands on something that is recognisably the semester page before a
 * single row comes back from Postgres.
 */

const STATS = [
  { label: "Courses", icon: BookOpen },
  { label: "Materials", icon: FileText },
  { label: "Chunks indexed", icon: Layers },
];

export default function Loading() {
  return (
    <LoadingShell>
      <div className="mx-auto max-w-4xl px-8 py-12">
        <div className="label-mono mb-3">Semester</div>
        <TitleSkeleton width="w-64" />
        <Skeleton className="mt-3.5 h-[15px] w-96 max-w-full" />

        <StatCardsSkeleton labels={STATS} />

        {/* Kept in step with page.tsx. A shell describing an older version of
            the page is a worse lie than a grey box. */}
        <div className="label-mono mb-3 mt-10">Pressure</div>
        <div className="card p-5">
          <Skeleton className="h-[14px] w-4/5" />
          <div className="rule-fade my-3.5" />
          <Skeleton className="h-[13px] w-2/3" />
          <Skeleton className="mt-2 h-[13px] w-1/2" />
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

        <div className="label-mono mb-3 mt-10">Classroom Brains</div>
        <CourseCardsSkeleton />
      </div>
    </LoadingShell>
  );
}
