import Link from "next/link";
import { ArrowUpRight, CalendarClock } from "lucide-react";
import { assignCourseColors, BRAIN_STATUS, meaning } from "@syla/core";
import { getAccount, getCourses, timeAgo } from "@/lib/queries";
import { loadChangeDigest } from "@/lib/changes";
import { ChangeFeed } from "@/components/ChangeFeed";
import { loadSemesterPlan } from "@/lib/workload";
import { Plan } from "@/components/Plan";
import { NoCoursesYet } from "@/components/EmptyState";
import { Card, CourseDot, Page, PageHeader, Section, StatusChip } from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * The semester.
 *
 * Answers one question and nothing else: what should I do about this week.
 *
 * It used to open with three stat cards, which answer "what does Syla know" — a
 * real question, and the wrong one for the screen a student lands on every
 * session. Coverage and counts moved to Health, where somebody goes when they
 * doubt the product rather than when they are planning their Sunday night.
 */
export default async function SemesterPage() {
  const [account, courses] = await Promise.all([getAccount(), getCourses()]);

  // Loaded after the account, because both need the resolved user id. Free tier
  // keeps two weeks of change history, Pro a year, so the window follows the plan.
  const [digest, plan] = account
    ? await Promise.all([
        loadChangeDigest({
          userId: account.id,
          days: Math.min(account.limits.changeHistoryDays, 14),
        }),
        loadSemesterPlan({ userId: account.id }),
      ])
    : [null, null];

  const lastSynced =
    courses
      .map((c) => c.lastSyncedAt)
      .filter((v): v is string => Boolean(v))
      .sort()
      .at(-1) ?? null;

  const colors = assignCourseColors(courses.map((c) => c.id));
  const term = courses.find((c) => c.term)?.term;

  return (
    <Page>
      <PageHeader
        eyebrow="Semester"
        title={term ?? "Your semester"}
        description={
          courses.length === 0
            ? "Connect Canvas to start building your Classroom Brains."
            : `${courses.length} ${courses.length === 1 ? "class" : "classes"} available to your connected assistants. Last synced ${timeAgo(lastSynced)}.`
        }
      />

      {courses.length === 0 ? (
        <NoCoursesYet />
      ) : (
        <>
          {plan && (
            <Plan
              days={plan.days}
              densest={plan.densest}
              missed={plan.missed}
              horizonDays={plan.horizonDays}
            />
          )}

          {digest && (
            <Section title="What changed">
              <ChangeFeed digest={digest} />
            </Section>
          )}

          <Section
            title="Classes"
            action={
              <Link href="/courses" className="text-[12.5px] text-accent-ink hover:text-accent">
                All classes
              </Link>
            }
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {courses.map((c) => {
                const state = meaning(BRAIN_STATUS, c.brainStatus);
                return (
                  <Link
                    key={c.id}
                    href={`/courses/${c.id}`}
                    className="card group p-5 transition hover:shadow-[var(--shadow-lift)]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <CourseDot color={colors.get(c.id)?.dot ?? "#93c0fb"} />
                          <span className="truncate text-[15px] font-semibold tracking-[-0.01em] text-ink">
                            {c.code ?? c.name}
                          </span>
                          <StatusChip table={BRAIN_STATUS} value={c.brainStatus} />
                        </div>
                        <p className="mt-1.5 truncate text-[13px] text-ink-soft">{c.name}</p>
                        {c.professor && (
                          <p className="mt-0.5 truncate text-[13px] text-ink-faint">{c.professor}</p>
                        )}
                      </div>
                      <ArrowUpRight
                        size={16}
                        className="shrink-0 text-ink-faint transition group-hover:text-accent"
                      />
                    </div>

                    <div className="rule-fade my-4" />

                    <div className="flex items-center justify-between gap-3">
                      {/* The reason a class is not ready belongs on the card
                          rather than in a tooltip. A student reading "Needs
                          sources" with no explanation assumes it is broken. */}
                      <span className="min-w-0 truncate text-[12.5px] text-ink-faint">
                        {state.detail ?? `${c.artifactCount} indexed`}
                      </span>
                      {c.nextDue && (
                        <span className="inline-flex shrink-0 items-center gap-1.5 text-[12.5px] text-ink-soft">
                          <CalendarClock size={12} className="text-ink-faint" />
                          {new Date(c.nextDue.dueAt).toLocaleDateString(undefined, {
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          </Section>

          {account && courses.length >= account.limits.activeCourses && (
            <Card className="mt-4">
              <p className="text-[13px] leading-relaxed text-ink-soft">
                You are at the {account.tier === "free" ? "Free" : "Pro"} limit of{" "}
                {account.limits.activeCourses} syncing classes. Additional classes stay visible but
                pause syncing.
              </p>
            </Card>
          )}
        </>
      )}
    </Page>
  );
}
