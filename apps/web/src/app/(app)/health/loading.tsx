import { FileText, Layers, RefreshCw } from "lucide-react";
import { LoadingShell, Skeleton, StatCardsSkeleton, ListRowsSkeleton } from "@/components/Skeleton";

/**
 * Health shell.
 *
 * The whole heading is fixed copy and renders for real, because this page's
 * title never depends on data. Only the numbers and the rows are ghosts, which
 * is the rule: anything the server has to look up gets a ghost, anything known
 * at build time does not.
 */
const STATS = [
  { label: "Materials", icon: FileText },
  { label: "Chunks indexed", icon: Layers },
  { label: "Could not read", icon: RefreshCw },
];

export default function Loading() {
  return (
    <LoadingShell>
      <div className="mx-auto max-w-[74rem] px-8 py-10">
        <div className="label-mono mb-3">Health</div>
        <h1 className="text-[34px] font-medium leading-tight tracking-[-0.02em] text-ink">
          What Syla has, and what it could not read
        </h1>
        <Skeleton className="mt-3.5 h-[15px] w-[30rem] max-w-full" />

        <StatCardsSkeleton labels={STATS} />

        <div className="label-mono mb-3 mt-10">By class</div>
        <ListRowsSkeleton count={3} lines={2} trailing />

        <div className="label-mono mb-3 mt-10">Recent syncs</div>
        <ListRowsSkeleton count={4} lines={2} trailing />
      </div>
    </LoadingShell>
  );
}
