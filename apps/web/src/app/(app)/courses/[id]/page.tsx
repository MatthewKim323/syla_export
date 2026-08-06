import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Megaphone } from "lucide-react";
import { getAnnouncements, getCourseHeader, getWorkGroups } from "@/lib/course";
import { CourseHeader } from "@/components/CourseHeader";
import { RemoveCourse } from "@/components/RemoveCourse";
import { timeAgo } from "@/lib/queries";
import { CardList, EmptyLine, Page, Section } from "@/components/ui";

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
    getWorkGroups(id),
    getAnnouncements(id),
  ]);
  if (!course) notFound();

  const upcoming = work.upcoming.slice(0, 4);

  return (
    <Page>
      <CourseHeader course={course} active="" />

      <div className="grid gap-8 lg:grid-cols-2">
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

      <details className="group mt-10 border-t border-line pt-4">
        <summary className="flex cursor-pointer list-none items-center justify-between text-[12.5px] text-ink-faint transition hover:text-ink">
          <span>Course settings</span>
          <span className="text-accent-ink group-open:hidden">Open</span>
          <span className="hidden text-accent-ink group-open:inline">Close</span>
        </summary>
        <div className="mt-4 max-w-md">
          <p className="mb-3 text-[12.5px] text-ink-faint">
            Last synced {timeAgo(course.lastSyncedAt)}
          </p>
          <RemoveCourse courseId={course.id} label={course.code ?? course.name} />
        </div>
      </details>
    </Page>
  );
}
