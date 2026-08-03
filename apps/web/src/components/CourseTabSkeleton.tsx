import { LoadingShell, Skeleton, ListRowsSkeleton } from "@/components/Skeleton";

/**
 * Shell for the class tabs.
 *
 * The tab bar renders for real, because which tabs exist never depends on data
 * and a student who clicked Materials should see Materials underlined while the
 * rows arrive. Only the class name, the counts, and the rows are ghosts.
 */
export function CourseTabSkeleton({
  active,
  groups = 2,
}: {
  active: string;
  groups?: number;
}) {
  const TABS = ["Overview", "Lectures", "Materials", "Work"];

  return (
    <LoadingShell>
      <div className="mx-auto max-w-[74rem] px-8 py-10">
        <Skeleton className="h-[13px] w-20" />
        <div className="mt-5 flex items-center gap-2.5">
          <Skeleton className="h-2 w-2 rounded-full" />
          <Skeleton className="h-[32px] w-56 rounded-[10px]" />
        </div>
        <Skeleton className="mt-2.5 h-[14px] w-80 max-w-full" />
        <Skeleton className="mt-2 h-[12px] w-64 max-w-full" />

        <nav className="mt-6 flex gap-1 border-b border-line">
          {TABS.map((t) => (
            <span
              key={t}
              className={`-mb-px border-b-2 px-3 py-2 text-[13.5px] font-medium ${
                t === active ? "border-accent text-ink" : "border-transparent text-ink-soft"
              }`}
            >
              {t}
            </span>
          ))}
        </nav>

        {Array.from({ length: groups }, (_, i) => (
          <div key={i} className="mt-10">
            <Skeleton className="mb-3 h-[12px] w-32" />
            <ListRowsSkeleton count={4} lines={2} trailing />
          </div>
        ))}
      </div>
    </LoadingShell>
  );
}
