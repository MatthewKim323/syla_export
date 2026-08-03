import { LoadingShell, ListRowsSkeleton, Skeleton } from "@/components/Skeleton";

/**
 * Settings shell.
 *
 * Every heading on this page is fixed copy and renders for real. Only the
 * account values and the activity rows are ghosts.
 */
export default function Loading() {
  return (
    <LoadingShell>
      <div className="mx-auto max-w-[44rem] px-8 py-10">
        <div className="label-mono mb-3">Settings</div>
        <h1 className="text-[34px] font-medium leading-tight tracking-[-0.02em] text-ink">
          Your account
        </h1>
        <Skeleton className="mt-3.5 h-[15px] w-[28rem] max-w-full" />

        <div className="label-mono mb-3 mt-10">Account</div>
        <div className="card p-5">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex items-center justify-between gap-4 py-2">
              <Skeleton className="h-[13px] w-24" />
              <Skeleton className="h-[13px] w-40" />
            </div>
          ))}
        </div>

        <div className="label-mono mb-3 mt-10">Reading</div>
        <ListRowsSkeleton count={2} lines={2} trailing />

        <div className="label-mono mb-3 mt-10">What your assistants asked for</div>
        <ListRowsSkeleton count={5} lines={3} trailing />
      </div>
    </LoadingShell>
  );
}
