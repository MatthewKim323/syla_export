import { ListRowsSkeleton, LoadingShell, Skeleton } from "@/components/Skeleton";

/**
 * Connections shell.
 *
 * This page waits on three queries (account, devices, grants), so it is the
 * slowest of the three tabs and benefits most. The header and both section
 * labels are fixed copy and render for real; only the browser list and the
 * assistant rows are ghosts.
 */
export default function Loading() {
  return (
    <LoadingShell>
      <div className="mx-auto max-w-4xl px-8 py-12">
        <div className="label-mono mb-3">Connections</div>
        <h1 className="text-[40px] font-medium leading-tight tracking-[-0.02em] text-ink">
          What can reach your classes
        </h1>
        <p className="mt-2 text-[15px] text-ink-soft">
          Syla only sends the specific course context an assistant asks for, on the request it asks
          for it.
        </p>

        <div className="label-mono mb-3 mt-9">Browsers</div>
        <ListRowsSkeleton count={1} lines={2} trailing={false} />

        <div className="label-mono mb-3 mt-9">Assistants</div>
        <div className="card divide-y divide-[var(--color-line-soft)] p-1">
          {["Claude", "ChatGPT"].map((name) => (
            <div key={name} className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="flex items-center gap-3">
                <Skeleton className="h-8 w-8 rounded-xl" />
                <div>
                  <div className="text-[14px] font-medium text-ink">{name}</div>
                  <Skeleton className="mt-1.5 h-[13px] w-52" />
                </div>
              </div>
              <Skeleton className="h-[30px] w-24 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </LoadingShell>
  );
}
