import { LoadingShell, Skeleton, TitleSkeleton } from "@/components/Skeleton";

/**
 * Lecture shell.
 *
 * This file is not optional. A loading.tsx covers its own segment and every
 * child segment without one, so without it the course detail shell flashes on
 * the way here: the wrong heading, the wrong layout, and then a jump. A ghost
 * of the wrong page is worse than no ghost.
 *
 * Only the note body ghosts. The back link and the section headings are fixed
 * copy and render for real, so the page is oriented before a single row of the
 * document arrives.
 */
export default function Loading() {
  return (
    <LoadingShell>
      <div className="mx-auto grid max-w-[74rem] grid-cols-1 gap-10 px-8 py-10 xl:grid-cols-[minmax(0,1fr)_210px]">
        <div className="min-w-0 max-w-[44rem]">
          <Skeleton className="h-[15px] w-24" />

          <div className="mt-5 flex gap-2">
            <Skeleton className="h-[26px] w-24 rounded-full" />
            <Skeleton className="h-[26px] w-20 rounded-full" />
            <Skeleton className="h-[26px] w-28 rounded-full" />
          </div>

          <div className="mt-4">
            <TitleSkeleton width="w-72" />
          </div>
          <Skeleton className="mt-3 h-[13px] w-80 max-w-full" />

          <Skeleton className="mt-8 h-[38px] w-[340px] max-w-full rounded-full" />

          <div className="mt-8 space-y-2.5">
            <Skeleton className="h-[17px] w-full" />
            <Skeleton className="h-[17px] w-11/12" />
            <Skeleton className="h-[17px] w-4/5" />
          </div>

          {["The ideas", "The maths", "The pictures"].map((heading) => (
            <section key={heading} className="mt-11">
              <h2 className="text-[21px] font-semibold tracking-[-0.015em] text-ink">{heading}</h2>
              <div className="card mt-5 space-y-2.5 p-5">
                <Skeleton className="h-[15px] w-40" />
                <Skeleton className="h-[16px] w-full" />
                <Skeleton className="h-[16px] w-10/12" />
              </div>
              <div className="card mt-3 space-y-2.5 p-5">
                <Skeleton className="h-[15px] w-48" />
                <Skeleton className="h-[16px] w-full" />
                <Skeleton className="h-[16px] w-3/4" />
              </div>
            </section>
          ))}
        </div>

        <div className="hidden xl:block">
          <Skeleton className="h-[11px] w-24" />
          <div className="mt-3 space-y-2.5">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-[14px] w-28" />
            ))}
          </div>
        </div>
      </div>
    </LoadingShell>
  );
}
