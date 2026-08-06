import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { getAccount, getAppShell, timeAgo } from "@/lib/queries";
import { loadChangeDigest } from "@/lib/changes";
import { loadSemesterPlan } from "@/lib/workload";
import { ChangeFeed } from "@/components/ChangeFeed";
import { Plan } from "@/components/Plan";
import { NoCoursesYet } from "@/components/EmptyState";
import { Page, PageHeader, Section } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function TermPage() {
  const account = await getAccount();
  if (!account) return null;
  const shell = await getAppShell(account);
  const courseIds = shell.currentTerm?.courses.map((course) => course.id) ?? [];
  const [digest, plan] = await Promise.all([
    loadChangeDigest({
      userId: account.id,
      days: Math.min(account.limits.changeHistoryDays, 14),
      courseIds: courseIds.length ? courseIds : null,
    }),
    loadSemesterPlan({ userId: account.id, courseIds: courseIds.length ? courseIds : null }),
  ]);

  const repairCourses = shell.currentTerm?.courses.filter((course) => course.needsRepair) ?? [];
  const newestSync = shell.currentTerm?.courses.length
    ? await (async () => {
        const { getCourses } = await import("@/lib/queries");
        const rows = await getCourses();
        return rows
          .filter((course) => courseIds.includes(course.id))
          .map((course) => course.lastSyncedAt)
          .filter((value): value is string => Boolean(value))
          .sort()
          .at(-1) ?? null;
      })()
    : null;

  return (
    <Page>
      <PageHeader
        eyebrow={shell.calendarLabel}
        title={shell.currentTerm?.label ?? `Your ${shell.calendarLabel.toLowerCase()}`}
        description={
          shell.currentTerm
            ? `${shell.currentTerm.courses.length} active ${
                shell.currentTerm.courses.length === 1 ? "course" : "courses"
              } · synced ${timeAgo(newestSync)}`
            : "Connect Canvas to build your current academic context."
        }
      />

      {!shell.currentTerm ? (
        <NoCoursesYet />
      ) : (
        <>
          {repairCourses.length > 0 && (
            <Link
              href="/connections"
              className="mb-8 flex items-start gap-3 border-y border-warn/30 bg-warn-soft px-4 py-3 text-[13px] leading-relaxed text-warn"
            >
              <AlertTriangle size={15} className="mt-0.5 shrink-0" />
              {repairCourses.length} {repairCourses.length === 1 ? "course needs" : "courses need"}
              attention before Syla can trust the latest context.
            </Link>
          )}

          <Section
            title="Briefing"
            action={
              <Link href="/changes" className="text-[12.5px] text-accent-ink hover:text-accent">
                All changes
              </Link>
            }
          >
            <ChangeFeed digest={digest} limit={4} />
          </Section>

          <Plan
            days={plan.days}
            densest={plan.densest}
            missed={plan.missed}
            horizonDays={plan.horizonDays}
          />
        </>
      )}
    </Page>
  );
}
