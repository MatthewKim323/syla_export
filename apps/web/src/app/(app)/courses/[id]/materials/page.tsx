import { notFound } from "next/navigation";
import { ExternalLink, FileText } from "lucide-react";
import { PARSE_STATUS, meaning } from "@syla/core";
import { getCourseHeader, getMaterials } from "@/lib/course";
import { CourseHeader } from "@/components/CourseHeader";
import { Card, CardList, Empty, Page, Section, StatusChip } from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * The honest answer to "what does Syla know about this class".
 *
 * Everything is listed, including what was deliberately not indexed. A student
 * who synced a dataset and cannot find it here concludes the sync is broken;
 * seeing it as skipped, with the reason, is the difference between a product
 * that made a decision and one that lost a file.
 *
 * Grouped by state rather than filtered by a control, because the question is
 * almost never "show me only the PDFs". It is "is anything missing", and the
 * answer to that is the shape of the groups.
 */

function size(bytes: number | null): string | null {
  if (!bytes) return null;
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

export default async function MaterialsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [course, materials] = await Promise.all([getCourseHeader(id), getMaterials(id)]);
  if (!course) notFound();

  const indexed = materials.filter((m) => m.parseStatus === "parsed");
  const waiting = materials.filter((m) => m.parseStatus === "pending" || m.parseStatus === "parsing");
  const skipped = materials.filter((m) => m.parseStatus === "skipped");
  const failed = materials.filter((m) => m.parseStatus === "failed");

  const groups = [
    {
      key: "indexed",
      title: "Indexed",
      description: "Searchable by your connected assistants, with citations.",
      items: indexed,
    },
    {
      key: "failed",
      title: "Could not be read",
      description: "Downloaded, but the text could not be extracted.",
      items: failed,
    },
    {
      key: "waiting",
      title: "Waiting",
      description: "Collected and queued. These become searchable once indexed.",
      items: waiting,
    },
    {
      key: "skipped",
      title: "Skipped on purpose",
      description: meaning(PARSE_STATUS, "skipped").detail,
      items: skipped,
    },
  ].filter((g) => g.items.length > 0);

  return (
    <Page>
      <CourseHeader course={course} active="materials" />

      {materials.length === 0 ? (
        <Empty icon={FileText} title="Nothing collected yet">
          Course materials appear here once the extension syncs them. This list is the honest answer
          to what Syla actually has for this class.
        </Empty>
      ) : (
        groups.map((group) => (
          <Section key={group.key} title={`${group.title} · ${group.items.length}`} description={group.description}>
            <CardList>
              {group.items.map((m) => {
                const meta = [
                  m.kind,
                  m.pageCount ? `${m.pageCount} pages` : null,
                  size(m.byteSize),
                ]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <div key={m.id} className="flex items-start gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {m.sourceUrl ? (
                          <a
                            href={m.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-w-0 items-center gap-1.5 truncate text-[14px] text-ink transition hover:text-accent-ink"
                          >
                            <span className="truncate">{m.title}</span>
                            <ExternalLink size={11} className="shrink-0 text-ink-faint" />
                          </a>
                        ) : (
                          <span className="truncate text-[14px] text-ink">{m.title}</span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[12.5px] text-ink-faint">
                        {meta}
                        {/* The stored reason, verbatim, wherever there is one.
                            "Failed" is not actionable; "password protected" is. */}
                        {m.reason && ` · ${m.reason}`}
                      </p>
                    </div>
                    <StatusChip table={PARSE_STATUS} value={m.parseStatus} />
                  </div>
                );
              })}
            </CardList>
          </Section>
        ))
      )}

      {materials.length >= 500 && (
        <Card className="mt-4">
          <p className="text-[13px] text-ink-soft">
            Showing the 500 most recent files. This class has more, and all of them are searchable.
          </p>
        </Card>
      )}
    </Page>
  );
}
