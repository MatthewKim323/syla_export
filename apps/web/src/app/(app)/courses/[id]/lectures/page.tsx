import Link from "next/link";
import { notFound } from "next/navigation";
import { BookOpen, ExternalLink } from "lucide-react";
import { NOTE_STATUS } from "@syla/core";
import { getCourseHeader, getLectures } from "@/lib/course";
import { CourseHeader } from "@/components/CourseHeader";
import { Card, CardList, Empty, Page, Section, StatusChip } from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * Lectures for one class.
 *
 * Lists every slide deck, not only the ones a note has been written for. The
 * gap between the two is the most useful thing on this tab: it is exactly what
 * is still available to read, and hiding it makes a class with twenty unwritten
 * lectures look like a class with three.
 *
 * Notes are written when a lecture is first opened, so an unwritten row is not
 * an error state and must not look like one.
 */
export default async function LecturesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [course, lectures] = await Promise.all([getCourseHeader(id), getLectures(id)]);
  if (!course) notFound();

  const written = lectures.filter((l) => l.noteId);
  const unwritten = lectures.filter((l) => !l.noteId);

  return (
    <Page>
      <CourseHeader course={course} active="lectures" />

      {lectures.length === 0 ? (
        <Empty icon={BookOpen} title="No lecture slides yet">
          Syla writes notes from slide decks. None have synced for this class, so there is nothing
          to write from. Decks appear here once the extension reaches the Files or Modules tab.
        </Empty>
      ) : (
        <>
          {written.length > 0 && (
            <Section title={`Notes · ${written.length}`}>
              <CardList>
                {written.map((l) => (
                  <Link
                    key={l.artifactId}
                    href={`/courses/${course.id}/lectures/${l.noteId}`}
                    className="flex items-center gap-3 rounded-[12px] px-4 py-3 transition hover:bg-[color:rgba(13,30,62,0.03)]"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] text-ink">{l.title}</span>
                      <span className="mt-0.5 block text-[12.5px] text-ink-faint">
                        {[
                          l.lectureNumber ? `Lecture ${l.lectureNumber}` : null,
                          l.lectureDate
                            ? new Date(l.lectureDate).toLocaleDateString(undefined, {
                                month: "short",
                                day: "numeric",
                              })
                            : null,
                          l.pageCount ? `${l.pageCount} slides` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                    {l.status && l.status !== "ready" && (
                      <StatusChip table={NOTE_STATUS} value={l.status} />
                    )}
                  </Link>
                ))}
              </CardList>
            </Section>
          )}

          {unwritten.length > 0 && (
            <Section
              title={`Not written yet · ${unwritten.length}`}
              description="Notes are written the first time a lecture is opened, so these are ready when you are rather than generated in advance."
            >
              <CardList>
                {unwritten.map((l) => (
                  <div key={l.artifactId} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] text-ink-soft">{l.deckTitle}</span>
                      {l.pageCount && (
                        <span className="mt-0.5 block text-[12.5px] text-ink-faint">
                          {l.pageCount} slides
                        </span>
                      )}
                    </div>
                    {l.sourceUrl && (
                      <a
                        href={l.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 text-[12.5px] text-accent-ink transition hover:text-accent"
                      >
                        Open deck <ExternalLink size={11} />
                      </a>
                    )}
                  </div>
                ))}
              </CardList>
            </Section>
          )}

          <Card className="mt-6">
            <p className="text-[12.5px] leading-relaxed text-ink-soft">
              Every section of a note carries the slide it came from. That is what makes it
              checkable, and it is the same discipline your assistant follows when it cites a
              passage.
            </p>
          </Card>
        </>
      )}
    </Page>
  );
}
