import { notFound } from "next/navigation";
import { FileText } from "lucide-react";
import { getCourseHeader } from "@/lib/course";
import { getCourseSources, getSyncRuns } from "@/lib/queries";
import { CourseHeader } from "@/components/CourseHeader";
import { SourceBrowser, SyncHistory } from "@/components/SourceBrowser";
import { Empty, Page, Section } from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * The honest answer to "what does Syla know about this class".
 *
 * Built on the source report rather than on `parse_status`, because that column
 * records whether a file was *read* and not whether it can be *found*: a
 * document can parse cleanly and still be invisible when its chunks were never
 * embedded. Deriving state from the chunks that exist is the only version of
 * this screen that can be called honest, which is the whole point of it.
 */
export default async function MaterialsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [course, sources, runs] = await Promise.all([
    getCourseHeader(id),
    getCourseSources(id),
    getSyncRuns(id),
  ]);
  if (!course) notFound();

  return (
    <Page>
      <CourseHeader course={course} active="materials" />

      {course.materials === 0 ? (
        <Empty icon={FileText} title="Nothing collected yet">
          Course materials appear here once the extension syncs them. This list is the honest answer
          to what Syla actually has for this class.
        </Empty>
      ) : (
        <>
          <Section>
            <SourceBrowser report={sources} />
          </Section>

          <Section
            title="Recent syncs"
            description="A sync is partly complete when material was lost, not when it merely had something to say."
          >
            <SyncHistory runs={runs} />
          </Section>
        </>
      )}
    </Page>
  );
}
