import Link from "next/link";
import { ArrowUpRight, BookOpen, CalendarClock, FileText, Layers } from "lucide-react";
import { getAccount, getCourses, timeAgo } from "@/lib/queries";
import { loadChangeDigest } from "@/lib/changes";
import { ChangeFeed } from "@/components/ChangeFeed";
import { loadWorkload } from "@/lib/workload";
import { WorkloadPanel } from "@/components/WorkloadPanel";
import { NoCoursesYet } from "@/components/EmptyState";

export const dynamic = "force-dynamic";

const STATUS_STYLES: Record<string, { chip: string; label: string }> = {
  ready: { chip: "bg-accent-soft text-accent-ink", label: "Brain ready" },
  syncing: { chip: "bg-cyan text-ink", label: "Syncing" },
  attention: { chip: "bg-amber-100 text-amber-900", label: "Needs sources" },
  empty: { chip: "bg-surface-2 text-ink-faint", label: "No sources" },
  error: { chip: "bg-red-100 text-red-800", label: "Sync failed" },
};

function dueLabel(dueAt: string): string {
  const date = new Date(dueAt);
  const days = Math.round((date.getTime() - Date.now()) / 86_400_000);
  const weekday = date.toLocaleDateString(undefined, { weekday: "short" });
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  if (days < 7) return weekday;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export default async function SemesterPage() {
  const [account, courses] = await Promise.all([getAccount(), getCourses()]);

  // Loaded after the account, because it needs the resolved user id. Free tier
  // keeps two weeks of history, Pro a year, so the window follows the plan.
  const [digest, workload] = account
    ? await Promise.all([
        loadChangeDigest({
          userId: account.id,
          days: Math.min(account.limits.changeHistoryDays, 14),
        }),
        loadWorkload({ userId: account.id }),
      ])
    : [null, null];

  const materials = courses.reduce((n, c) => n + c.artifactCount, 0);
  const chunks = courses.reduce((n, c) => n + c.chunkCount, 0);
  const lastSynced = courses
    .map((c) => c.lastSyncedAt)
    .filter((v): v is string => Boolean(v))
    .sort()
    .at(-1) ?? null;

  const stats = [
    { label: "Courses", value: courses.length, icon: BookOpen },
    { label: "Materials", value: materials, icon: FileText },
    { label: "Chunks indexed", value: chunks, icon: Layers },
  ];

  return (
    <div className="mx-auto max-w-4xl px-8 py-12">
      <div className="label-mono mb-3">Semester</div>
      <h1 className="text-[40px] font-medium leading-tight tracking-[-0.02em] text-ink">
        {courses.find((c) => c.term)?.term ?? "Your semester"}
      </h1>
      <p className="mt-2 text-[15px] text-ink-soft">
        {courses.length === 0
          ? "Connect Canvas to start building your Classroom Brains."
          : `Available to your connected assistants. Last synced ${timeAgo(lastSynced)}.`}
      </p>

      <div className="mt-7 grid gap-3 sm:grid-cols-3">
        {stats.map((s) => (
          <div key={s.label} className="card p-5">
            <div className="flex items-center gap-2 text-ink-soft">
              <s.icon size={15} />
              <span className="label-mono">{s.label}</span>
            </div>
            <div className="mt-3 font-mono text-[36px] font-medium leading-none tabular-nums text-ink">
              {s.value.toLocaleString()}
            </div>
          </div>
        ))}
      </div>

      {workload && courses.length > 0 && (
        <>
          <div className="label-mono mb-3 mt-10">Pressure</div>
          <WorkloadPanel analysis={workload} />
        </>
      )}

      {digest && courses.length > 0 && (
        <>
          <div className="label-mono mb-3 mt-10">What changed</div>
          <ChangeFeed digest={digest} />
        </>
      )}

      <div className="label-mono mb-3 mt-10">Classroom Brains</div>

      {courses.length === 0 ? (
        <NoCoursesYet />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {courses.map((c) => {
            const status = STATUS_STYLES[c.brainStatus] ?? STATUS_STYLES.empty;
            return (
              <Link
                key={c.id}
                href={`/courses/${c.id}`}
                className="card group p-5 transition hover:shadow-[var(--shadow-lift)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
                        {c.code ?? c.name}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${status.chip}`}
                      >
                        {c.brainStatus === "syncing" ? (
                          <span className="syla-glow-text">{status.label}</span>
                        ) : (
                          status.label
                        )}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-[13px] text-ink-soft">{c.name}</p>
                    {c.professor && (
                      <p className="mt-0.5 text-[13px] text-ink-faint">{c.professor}</p>
                    )}
                  </div>
                  <ArrowUpRight
                    size={16}
                    className="shrink-0 text-ink-faint transition group-hover:text-accent"
                  />
                </div>

                <div className="rule-fade my-4" />

                <div className="flex items-center justify-between">
                  <span className="label-mono">
                    {c.artifactCount} {c.artifactCount === 1 ? "material" : "materials"}
                  </span>
                  {c.nextDue ? (
                    <span className="inline-flex items-center gap-1.5 truncate text-[13px] text-ink-soft">
                      <CalendarClock size={13} className="shrink-0 text-ink-faint" />
                      {c.nextDue.title}, {dueLabel(c.nextDue.dueAt)}
                    </span>
                  ) : (
                    <span className="text-[13px] text-ink-faint">Nothing due</span>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {account && courses.length >= account.limits.activeCourses && (
        <p className="mt-4 rounded-2xl border border-line bg-sidebar px-5 py-4 text-[13px] leading-relaxed text-ink-soft">
          You are at the {account.tier === "pro" ? "Pro" : "Free"} limit of{" "}
          {account.limits.activeCourses} syncing courses. Additional classes stay visible but pause
          syncing.
        </p>
      )}
    </div>
  );
}
