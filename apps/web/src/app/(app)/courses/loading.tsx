import { ListRowsSkeleton, LoadingShell } from "@/components/Skeleton";

/**
 * Courses shell.
 *
 * Nothing above the list depends on the database, so the entire header renders
 * for real. This route is the clearest case for the pattern: the page is
 * complete and readable immediately, and the only thing that arrives late is
 * the list of courses itself.
 */
export default function Loading() {
  return (
    <LoadingShell>
      <div className="mx-auto max-w-4xl px-8 py-12">
        <div className="label-mono mb-3">Courses</div>
        <h1 className="text-[40px] font-medium leading-tight tracking-[-0.02em] text-ink">
          Classroom Brains
        </h1>
        <p className="mt-2 text-[15px] text-ink-soft">
          Every course keeps its own persistent context. Retrieval is scoped to one course unless
          you deliberately ask across the current term.
        </p>

        <div className="mt-7">
          <ListRowsSkeleton count={5} lines={3} />
        </div>
      </div>
    </LoadingShell>
  );
}
