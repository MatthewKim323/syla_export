import Link from "next/link";
import { Activity, Download } from "lucide-react";
import { SUBSCRIPTION_STATUS, TIER_LABEL, meaning } from "@syla/core";
import { getAccount, timeAgo } from "@/lib/queries";
import { describeTool, loadActivity } from "@/lib/activity";
import { ReadingPrefs } from "@/components/ReadingPrefs";
import { DeleteAccount } from "@/components/DeleteAccount";
import {
  Chip,
  SettingRow,
  SettingSection,
  SettingValue,
  EmptyLine,
  Page,
  PageHeader,
} from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * Account, reading, and the record of what left it.
 *
 * The activity section is the important half. docs/PRODUCT.md §35 promises a
 * student knows what is connected and what is shared, and the second half of
 * that was previously unanswerable: a student could see Claude held a token and
 * had no way to learn what Claude had read.
 *
 * Per-tool permission switches were deliberately deferred in favour of this
 * (docs/OVERHAUL.md §0.1). A switchboard is a promise about the future; a log
 * is evidence about the past, and evidence is what earns trust.
 */
export default async function SettingsPage() {
  const [account, activity] = await Promise.all([getAccount(), loadActivity(40)]);

  if (!account) {
    return (
      <Page measure="read">
        <PageHeader eyebrow="Settings" title="Settings" />
        <EmptyLine>No account found for this session.</EmptyLine>
      </Page>
    );
  }

  const tier = meaning(TIER_LABEL, account.tier);
  const sub = meaning(SUBSCRIPTION_STATUS, account.subscriptionStatus);

  return (
    <Page measure="read">
      <PageHeader
        eyebrow="Settings"
        title="Your account"
        description="What Syla holds, how it reads, and exactly what your assistants have asked it for."
      />

      <SettingSection title="Account">
        <SettingRow label="Email" control={<SettingValue>{account.email}</SettingValue>} />
        <SettingRow
          label="Plan"
          description={
            // The reason a subscription state matters is stated rather than left
            // in a chip. past_due still entitles Pro, and a student who reads
            // only "Payment failed" assumes they have already lost access.
            sub.detail ?? undefined
          }
          control={
            <span className="inline-flex items-center gap-2">
              <SettingValue>{tier.label}</SettingValue>
              {account.subscriptionStatus !== "none" && <Chip tone={sub.tone}>{sub.label}</Chip>}
            </span>
          }
        />
        <SettingRow
          label="Classes syncing"
          control={<SettingValue>{account.limits.activeCourses} max</SettingValue>}
        />
        <SettingRow
          label="File size limit"
          control={<SettingValue>{account.limits.maxFileMb}MB</SettingValue>}
        />
        <SettingRow
          label="Connections"
          description="Canvas, ChatGPT, Claude, and what is coming."
          control={
            <Link href="/connections" className="text-[13px] text-accent-ink hover:text-accent">
              Manage
            </Link>
          }
        />
      </SettingSection>

      <SettingSection title="Reading" description="How lecture notes are written out for you.">
        <SettingRow label="Note style">
          <ReadingPrefs initial={account.notePrefs} />
        </SettingRow>
        <SettingRow
          label="When notes are written"
          description={`The first time you open a lecture, and kept afterwards on ${
            account.tier === "free" ? "your plan's history limit" : "your plan"
          }. A re-synced deck never costs a second generation.`}
        />
      </SettingSection>

      <SettingSection
        title="What your assistants asked for"
        description="Every request an assistant made, newest first. Syla records what was asked and how much came back, never the material itself."
      >
        {activity.length === 0 ? (
          <SettingRow
            label="Nothing yet"
            description="Once you connect ChatGPT or Claude and ask a question about a class, every request shows up here."
          />
        ) : (
          <div className="divide-y divide-[var(--color-line-soft)]">
            {activity.map((row) => (
              <div key={row.id} className="flex items-start gap-3 py-3">
                <Activity size={14} className="mt-1 shrink-0 text-ink-faint" />
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] text-ink">
                    <span className="font-medium">{row.assistant}</span> · {describeTool(row.tool)}
                  </p>
                  {row.query && (
                    // The student's own question, quoted. This is what makes the
                    // row recognisable rather than an audit line nobody reads.
                    <p className="mt-0.5 truncate text-[13px] italic text-ink-soft">
                      &ldquo;{row.query}&rdquo;
                    </p>
                  )}
                  <p className="mt-0.5 text-[12px] text-ink-faint">
                    {[
                      row.courseScope,
                      row.resultCount !== null ? `${row.resultCount} results` : null,
                      row.latencyMs !== null ? `${row.latencyMs}ms` : null,
                    ]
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
        )}
      </SettingSection>

      <SettingSection title="Privacy">
        <SettingRow
          label="What assistants receive"
          description="Only the context they ask for, on the request they ask for it. Connecting Syla does not send your semester into every conversation."
          control={
            <Link href="/privacy" className="text-[13px] text-accent-ink hover:text-accent">
              Read the policy
            </Link>
          }
        />
        <SettingRow
          label="Export your data"
          description="Everything Syla holds, as one JSON file. Course files are not included: they belong to your institution and stay in Canvas, so a second copy would be a liability rather than a service."
          control={
            // A plain anchor, not fetch-and-blob. The endpoint already sets
            // Content-Disposition, and the browser's own download is more
            // reliable than anything reimplemented on top of it.
            <a
              href="/api/me/export"
              download
              className="inline-flex h-[34px] items-center gap-1.5 rounded-full border border-line bg-card px-3.5 text-[13px] font-medium text-ink transition hover:bg-surface-2"
            >
              <Download size={13} /> Download
            </a>
          }
        />
      </SettingSection>

      <SettingSection title="Danger zone">
        <SettingRow
          label="Delete your account"
          description="Deletes every class, every note, and every stored file. Your Canvas account is untouched, and this cannot be undone."
        >
          <DeleteAccount email={account.email} />
        </SettingRow>
      </SettingSection>

    </Page>
  );
}
