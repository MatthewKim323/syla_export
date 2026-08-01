import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ListRowsSkeleton, LoadingShell, Skeleton, TitleSkeleton } from "@/components/Skeleton";

/**
 * Course detail shell.
 *
 * The heaviest page in the app: it loads the course, its assignments, and
 * every indexed source. Without this file, clicking a course card from the
 * dashboard left the dashboard on screen for the whole round trip, which is
 * exactly the dead click this work exists to remove.
 *
 * The back link is real and interactive immediately, so a mis-click costs
 * nothing. The title is the course code and has to be a ghost.
 */
export default function Loading() {
  return (
    <LoadingShell>
      <div className="mx-auto max-w-4xl px-8 py-12">
        <Link
          href="/courses"
          className="inline-flex items-center gap-1.5 text-[13px] text-ink-soft transition hover:text-ink"
        >
          <ArrowLeft size={14} /> Courses
        </Link>

        <Skeleton className="mb-3 mt-7 h-[11px] w-28" />
        <TitleSkeleton width="w-56" />
        <Skeleton className="mt-3.5 h-[15px] w-80 max-w-full" />
        <Skeleton className="mt-2.5 h-[13px] w-72 max-w-full" />

        <div className="label-mono mb-3 mt-9">Upcoming</div>
        <ListRowsSkeleton count={3} lines={1} />

        <div className="label-mono mb-3 mt-9">Sources</div>
        <ListRowsSkeleton count={6} lines={2} />
      </div>
    </LoadingShell>
  );
}
