import { notFound } from "next/navigation";
import { ChangeFeed } from "@/components/ChangeFeed";
import { CourseHeader } from "@/components/CourseHeader";
import { Page, Section } from "@/components/ui";
import { loadChangeDigest } from "@/lib/changes";
import { getCourseHeader } from "@/lib/course";
import { getAccount } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function CourseChangesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [account, course] = await Promise.all([getAccount(), getCourseHeader(id)]);
  if (!account || !course) notFound();
  const digest = await loadChangeDigest({
    userId: account.id,
    courseIds: [id],
    days: account.limits.changeHistoryDays,
  });

  return (
    <Page>
      <CourseHeader course={course} active="changes" />
      <Section
        title="Meaningful changes"
        description="Corrections, moved deadlines, new work, announcements, and source updates in this course."
      >
        <ChangeFeed digest={digest} limit={50} />
      </Section>
    </Page>
  );
}

