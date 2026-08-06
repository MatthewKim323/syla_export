import Link from "next/link";
import { Activity, Download } from "lucide-react";
import { redirect } from "next/navigation";
import { describeTool, loadActivity } from "@/lib/activity";
import { getAccount, getStudyProfile, timeAgo } from "@/lib/queries";
import { DeleteAccount } from "@/components/DeleteAccount";
import { StudyMemory } from "@/components/StudyMemory";
import { Page, PageHeader, SettingRow, SettingSection } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function DataSettingsPage() {
  const [account, activity, studyProfile] = await Promise.all([
    getAccount(),
    loadActivity(20),
    getStudyProfile(),
  ]);
  if (!account) redirect("/login");

  return (
    <Page measure="read">
      <PageHeader
        eyebrow="Settings"
        title="Privacy & data"
        description="See what Syla remembers, what your assistants accessed, and remove anything you no longer want stored."
      />

      <SettingSection title="Data controls">
        <SettingRow
          label="What assistants receive"
          description="Only context requested for the current question, never your entire term at once."
          control={
            <Link href="/privacy" className="text-[13px] text-accent-ink hover:text-accent">
              Policy
            </Link>
          }
        />
        <SettingRow
          label="Export your data"
          description="Download the account and academic data Syla stores as JSON."
          control={
            <a
              href="/api/me/export"
              download
              className="inline-flex h-[34px] items-center gap-1.5 rounded-md border border-line bg-card px-3 text-[13px] font-medium text-ink transition hover:bg-surface-2"
            >
              <Download size={13} /> Download
            </a>
          }
        />
      </SettingSection>

      {account.limits.learningMemory && (
        <SettingSection
          title="Learning memory"
          description="Patterns Syla has learned from your questions."
        >
          <SettingRow label="What Syla has noticed">
            <StudyMemory profile={studyProfile} />
          </SettingRow>
        </SettingSection>
      )}

      <SettingSection
        title="Assistant activity"
        description="A private record of what connected assistants requested from Syla."
      >
        {activity.length === 0 ? (
          <SettingRow label="No requests yet" />
        ) : (
          <details className="group py-4">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[13.5px] text-ink">
              <span>{activity.length} recent requests</span>
              <span className="text-[12.5px] text-accent-ink group-open:hidden">Review</span>
              <span className="hidden text-[12.5px] text-accent-ink group-open:inline">Close</span>
            </summary>
            <div className="mt-3 divide-y divide-[var(--color-line-soft)] border-t border-line-soft">
              {activity.map((row) => (
                <div key={row.id} className="flex items-start gap-3 py-3">
                  <Activity size={14} className="mt-1 shrink-0 text-ink-faint" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] text-ink">
                      <span className="font-medium">{row.assistant}</span> · {describeTool(row.tool)}
                    </p>
                    {row.query && (
                      <p className="mt-0.5 truncate text-[13px] italic text-ink-soft">
                        &ldquo;{row.query}&rdquo;
                      </p>
                    )}
                    <p className="mt-0.5 text-[12px] text-ink-faint">
                      {[row.courseScope, row.resultCount !== null ? `${row.resultCount} results` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <span className="shrink-0 text-[12px] text-ink-faint">
                    {timeAgo(row.occurredAt)}
                  </span>
                </div>
              ))}
            </div>
          </details>
        )}
      </SettingSection>

      <SettingSection title="Delete account">
        <SettingRow
          label="Delete everything"
          description="Removes your classes, notes, files, and connections. Your Canvas account is untouched."
        >
          <DeleteAccount email={account.email} />
        </SettingRow>
      </SettingSection>
    </Page>
  );
}
