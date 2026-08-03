import Link from "next/link";
import { assignCourseColors, BRAIN_STATUS, COURSE_COLORS, meaning } from "@syla/core";
import { getAccount, getCourses, timeAgo } from "@/lib/queries";
import { loadChangeDigest } from "@/lib/changes";
import { ChangeFeed } from "@/components/ChangeFeed";
import { loadSemesterPlan } from "@/lib/workload";
import { Plan } from "@/components/Plan";
import { NoCoursesYet } from "@/components/EmptyState";
import {
  Card,
  CardList,
  CardRow,
  CourseDot,
  Page,
  PageHeader,
  Section,
  StatusChip,
} from "@/components/ui";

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
            <CardList>
              {courses.map((c) => {
                const state = meaning(BRAIN_STATUS, c.brainStatus);
                return (
                  <CardRow
                    key={c.id}
                    href={`/courses/${c.id}`}
                    leading={<CourseDot color={colors.get(c.id)?.dot ?? COURSE_COLORS[0].dot} />}
                    title={
                      <span className="flex items-center gap-2">
                        <span className="truncate font-medium">{c.code ?? c.name}</span>
                        {c.brainStatus !== "ready" && (
                          <StatusChip table={BRAIN_STATUS} value={c.brainStatus} />
                        )}
                      </span>
                    }
                    // The reason a class is not ready belongs on the row rather
                    // than in a tooltip. A student reading "Needs sources" with
                    // no explanation assumes the product is broken.
                    subtitle={state.detail ?? c.name}
                    trailing={
                      c.nextDue ? (
                        <span className="text-[12.5px] text-ink-faint">
                          {new Date(c.nextDue.dueAt).toLocaleDateString(undefined, {
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                      ) : null
                    }
                  />
                );
              })}
            </CardList>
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
