import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Megaphone } from "lucide-react";
import { getAnnouncements, getCourseHeader, getWork } from "@/lib/course";
import { CourseHeader } from "@/components/CourseHeader";
import { RemoveCourse } from "@/components/RemoveCourse";
import { timeAgo } from "@/lib/queries";
import { Card, CardList, EmptyLine, KeyValue, Page, Section, Stat } from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * A class at a glance.
 *
 * Deliberately thin. Everything here points into a tab that holds the real
 * thing, because the previous version tried to be all four tabs at once and
 * ended up a truncated version of each: two hundred artifacts fetched to render
 * a list nobody could filter, above fifty assignments with no notion of whether
 * they were done.
 */
export default async function CoursePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [course, work, announcements] = await Promise.all([
    getCourseHeader(id),
    getWork(id),
    getAnnouncements(id),
  ]);
  if (!course) notFound();

  const now = Date.now();
  const upcoming = work
    .filter((w) => w.dueAt && new Date(w.dueAt).getTime() >= now && !w.submittedAt)
    .slice(0, 4);

  return (
    <Page>
      <CourseHeader course={course} active="" />

      <Section>
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat
            label="Materials"
            value={course.materials.toLocaleString()}
            href={`/courses/${course.id}/materials`}
            hint="Searchable by your assistants"
          />
          <Stat
            label="Lecture notes"
            value={`${course.notesReady} / ${course.slideDecks}`}
            href={`/courses/${course.id}/lectures`}
            hint={
              course.slideDecks === 0
                ? "No slide decks synced"
                : `${course.slideDecks - course.notesReady} still to write`
            }
          />
          <Stat
            label="Open work"
            value={work.filter((w) => !w.submittedAt).length}
            href={`/courses/${course.id}/work`}
            hint={`${work.length} total`}
          />
        </div>
      </Section>

      <div className="mt-10 grid gap-6 lg:grid-cols-2">
        <Section title="Coming up">
          {upcoming.length === 0 ? (
            <EmptyLine>
              Nothing due in this class. Everything with a deadline is on the{" "}
              <Link
                href={`/courses/${course.id}/work`}
                className="text-accent-ink hover:text-accent"
              >
                work tab
              </Link>
              .
            </EmptyLine>
          ) : (
            <CardList>
              {upcoming.map((w) => (
                <div key={w.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="min-w-0 flex-1 truncate text-[14px] text-ink">{w.title}</span>
                  <span className="shrink-0 text-[12.5px] text-ink-soft">
                    {w.dueAt &&
                      new Date(w.dueAt).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })}
                  </span>
                </div>
              ))}
            </CardList>
          )}
        </Section>

        <Section title="Recent announcements">
          {announcements.length === 0 ? (
            <EmptyLine>
              Nothing announced, or announcements were not reachable during sync.
            </EmptyLine>
          ) : (
            <CardList>
              {announcements.slice(0, 4).map((a) => (
                <div key={a.id} className="flex items-start gap-3 px-4 py-3">
                  <Megaphone size={14} className="mt-1 shrink-0 text-ink-faint" />
                  <div className="min-w-0 flex-1">
                    {a.htmlUrl ? (
                      <a
                        href={a.htmlUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-w-0 items-center gap-1.5 text-[13.5px] text-ink transition hover:text-accent-ink"
                      >
                        <span className="truncate">{a.title}</span>
                        <ExternalLink size={10} className="shrink-0 text-ink-faint" />
                      </a>
                    ) : (
                      <span className="block truncate text-[13.5px] text-ink">{a.title}</span>
                    )}
                    <span className="mt-0.5 block text-[12px] text-ink-faint">
                      {[a.author, timeAgo(a.postedAt)].filter(Boolean).join(" · ")}
                    </span>
                  </div>
                </div>
              ))}
            </CardList>
          )}
        </Section>
      </div>

      <Section title="This class">
        <Card>
          <dl className="divide-y divide-[var(--color-line-soft)]">
            <KeyValue label="Name">{course.name}</KeyValue>
            {course.professor && <KeyValue label="Professor">{course.professor}</KeyValue>}
            {course.term && <KeyValue label="Term">{course.term}</KeyValue>}
            <KeyValue label="Last synced">{timeAgo(course.lastSyncedAt)}</KeyValue>
          </dl>
        </Card>
      </Section>

      <Section
        title="Remove"
        description="Deletes this class and everything Syla holds for it. Your Canvas account is untouched."
      >
        <RemoveCourse courseId={course.id} label={course.code ?? course.name} />
      </Section>
    </Page>
  );
}
