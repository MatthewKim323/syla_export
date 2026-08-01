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

        <div className="label-mono mb-3 mt-10">Classroom Brains</div>
        <CourseCardsSkeleton />
      </div>
    </LoadingShell>
  );
}
