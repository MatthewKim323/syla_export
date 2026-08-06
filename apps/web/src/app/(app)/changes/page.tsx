import { redirect } from "next/navigation";
import { AcknowledgeChanges } from "@/components/AcknowledgeChanges";
import { ChangeFeed } from "@/components/ChangeFeed";
import { Page, PageHeader, Section } from "@/components/ui";
import { loadChangeDigest } from "@/lib/changes";
import { getAccount, getAppShell } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function ChangesPage() {
  const account = await getAccount();
  if (!account) redirect("/login");
  const shell = await getAppShell(account);
  const courseIds = shell.currentTerm?.courses.map((course) => course.id) ?? [];
  const digest = await loadChangeDigest({
    userId: account.id,
    days: account.limits.changeHistoryDays,
    courseIds: courseIds.length ? courseIds : null,
  });

  return (
    <Page>
      <AcknowledgeChanges />
      <PageHeader
        eyebrow={shell.calendarLabel}
        title="Changes"
        description={`Meaningful updates in ${shell.currentTerm?.label ?? "your current term"}, ranked by what can affect your next decision.`}
      />
      <Section>
        <ChangeFeed digest={digest} limit={20} moreHref={null} />
      </Section>
    </Page>
  );
}
