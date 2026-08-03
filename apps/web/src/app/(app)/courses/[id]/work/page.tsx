import { notFound } from "next/navigation";
import { ClipboardList, ExternalLink } from "lucide-react";
import { getCourseHeader, getWork, type Work } from "@/lib/course";
import { CourseHeader } from "@/components/CourseHeader";
import { Card, CardList, Chip, Empty, Page, Section } from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * Assignments and exams for one class.
 *
 * Split into what is coming, what was handed in, and what was missed, because
 * those are three different feelings and a single date-ordered list makes a
 * student find their own missed work in the middle of it.
 *
 * Grades are shown exactly as Canvas reported them and never computed. A
 * calculated course total that disagrees with the registrar is the kind of
 * wrong that ends trust in everything else on the page.
 */

function due(item: Work): string {
  if (!item.dueAt) return "No due date";
  return new Date(item.dueAt).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function Row({ item }: { item: Work }) {
  const scored = item.score !== null || item.grade;
  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        {item.htmlUrl ? (
          <a
            href={item.htmlUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-w-0 items-center gap-1.5 text-[14px] text-ink transition hover:text-accent-ink"
          >
            <span className="truncate">{item.title}</span>
            <ExternalLink size={11} className="shrink-0 text-ink-faint" />
          </a>
        ) : (
          <span className="block truncate text-[14px] text-ink">{item.title}</span>
        )}
        <p className="mt-0.5 text-[12.5px] text-ink-faint">
          {due(item)}
          {item.pointsPossible !== null && ` · ${item.pointsPossible} points`}
          {item.submissionTypes && ` · ${item.submissionTypes.replace(/_/g, " ")}`}
        </p>
      </div>
      {scored && (
        <Chip tone="info">
          {item.grade ?? `${item.score}${item.pointsPossible ? `/${item.pointsPossible}` : ""}`}
        </Chip>
      )}
    </div>
  );
}

export default async function WorkPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [course, work] = await Promise.all([getCourseHeader(id), getWork(id)]);
  if (!course) notFound();

  const now = Date.now();
  const upcoming = work.filter((w) => w.dueAt && new Date(w.dueAt).getTime() >= now && !w.submittedAt);
  const missed = work.filter((w) => w.dueAt && new Date(w.dueAt).getTime() < now && !w.submittedAt);
  const done = work.filter((w) => w.submittedAt);
  const undated = work.filter((w) => !w.dueAt && !w.submittedAt);

  return (
    <Page>
      <CourseHeader course={course} active="work" />

      {work.length === 0 ? (
        <Empty icon={ClipboardList} title="No assignments yet">
          Assignments appear after the first sync. If this class has work in Canvas and nothing is
          here, the sync may not have reached the assignments tab.
        </Empty>
      ) : (
        <>
          {upcoming.length > 0 && (
            <Section title={`Coming up · ${upcoming.length}`}>
              <CardList>
                {upcoming.map((w) => (
                  <Row key={w.id} item={w} />
                ))}
              </CardList>
            </Section>
          )}

          {missed.length > 0 && (
            <Section
              title={`Past due · ${missed.length}`}
              description="Deadline passed with nothing submitted. Canvas may still accept some of these."
            >
              <CardList>
                {missed.map((w) => (
                  <Row key={w.id} item={w} />
                ))}
              </CardList>
            </Section>
          )}

          {undated.length > 0 && (
            <Section
              title={`No deadline · ${undated.length}`}
              description="Work with no due date in Canvas. It is excluded from planning rather than given an invented date."
            >
              <CardList>
                {undated.map((w) => (
                  <Row key={w.id} item={w} />
                ))}
              </CardList>
            </Section>
          )}

          {done.length > 0 && (
            <Section title={`Submitted · ${done.length}`}>
              <CardList>
                {done.map((w) => (
                  <Row key={w.id} item={w} />
                ))}
              </CardList>
            </Section>
          )}

          <Card className="mt-6">
            <p className="text-[12.5px] leading-relaxed text-ink-soft">
              Scores are shown exactly as Canvas reported them. Syla never computes a course total,
              because a number that disagrees with your registrar is worse than no number.
            </p>
          </Card>
        </>
      )}
    </Page>
  );
}
