import Link from "next/link";
import { ArrowRight, ExternalLink } from "lucide-react";
import { getCourses, timeAgo } from "@/lib/queries";
import { NoCoursesYet } from "@/components/EmptyState";
import { Page, PageHeader, Section } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function CoursesPage() {
  const courses = await getCourses();
  const terms = new Map<string, typeof courses>();
  for (const course of courses) {
    const label = course.term ?? "Other courses";
    terms.set(label, [...(terms.get(label) ?? []), course]);
  }

  return (
    <Page measure="read">
      <PageHeader title="Courses" description="Current and previous classes known to Syla." />

      {courses.length === 0 ? (
        <NoCoursesYet />
      ) : (
        [...terms.entries()].map(([term, rows]) => (
          <Section key={term} title={term}>
            <div className="divide-y divide-[var(--color-line-soft)] border-y border-line">
              {rows.map((course) => (
                <div key={course.id} className="flex items-center gap-4 py-3.5">
                  <Link href={`/courses/${course.id}`} className="min-w-0 flex-1">
                    <span className="block text-[14px] font-semibold text-ink transition hover:text-accent">
                      {course.code ?? course.name}
                    </span>
                    <span className="mt-0.5 block truncate text-[13px] text-ink-soft">
                      {course.name}
                    </span>
                    <span className="mt-0.5 block text-[12px] text-ink-faint">
                      {[course.professor, `synced ${timeAgo(course.lastSyncedAt)}`]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </Link>
                  {course.canvasUrl && (
                    <a
                      href={course.canvasUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-ink-faint transition hover:bg-surface-2 hover:text-ink"
                      aria-label="Open in Canvas"
                    >
                      <ExternalLink size={13} />
                    </a>
                  )}
                  <Link
                    href={`/courses/${course.id}`}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-ink-faint transition hover:bg-surface-2 hover:text-ink"
                    aria-label={`Open ${course.code ?? course.name}`}
                  >
                    <ArrowRight size={15} />
                  </Link>
                </div>
              ))}
            </div>
          </Section>
        ))
      )}
    </Page>
  );
}
