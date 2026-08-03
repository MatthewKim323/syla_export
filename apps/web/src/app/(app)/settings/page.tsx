import Link from "next/link";
import { Activity, BookOpen, Download, ShieldCheck } from "lucide-react";
import { SUBSCRIPTION_STATUS, TIER_LABEL, meaning } from "@syla/core";
import { getAccount, timeAgo } from "@/lib/queries";
import { describeTool, loadActivity } from "@/lib/activity";
import { ReadingPrefs } from "@/components/ReadingPrefs";
import { DeleteAccount } from "@/components/DeleteAccount";
import {
  Card,
  CardList,
  Chip,
  EmptyLine,
  KeyValue,
  Page,
  PageHeader,
  Section,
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

      <Section title="Account">
        <Card>
          <dl className="divide-y divide-[var(--color-line-soft)]">
            <KeyValue label="Email">{account.email}</KeyValue>
            <KeyValue label="Plan">
              <span className="inline-flex items-center gap-2">
                {tier.label}
                {account.subscriptionStatus !== "none" && (
                  <Chip tone={sub.tone}>{sub.label}</Chip>
                )}
              </span>
            </KeyValue>
            <KeyValue label="Classes syncing">{account.limits.activeCourses} max</KeyValue>
            <KeyValue label="File size limit">{account.limits.maxFileMb}MB</KeyValue>
          </dl>
          {/* The reason a subscription state matters is stated rather than left
              in a chip. past_due still entitles Pro, and a student who reads
              only "Payment failed" assumes they have already lost access. */}
          {sub.detail && (
            <p className="mt-4 border-t border-line-soft pt-3 text-[13px] leading-relaxed text-ink-soft">
              {sub.detail}
            </p>
          )}
          <p className="mt-3 text-[13px] text-ink-soft">
            <Link href="/connections" className="text-accent-ink hover:text-accent">
              Manage plan and connections
            </Link>
          </p>
        </Card>
      </Section>

      <Section
        title="Reading"
        description="How lecture notes are written out for you."
      >
        <ReadingPrefs initial={account.notePrefs} />
      </Section>

      <Section
        title="What your assistants asked for"
        description="Every request an assistant made, newest first. Syla records what was asked and how much came back, never the material itself."
      >
        {activity.length === 0 ? (
          <EmptyLine>
            Nothing yet. Once you connect ChatGPT or Claude and ask a question about a class, every
            request shows up here.
          </EmptyLine>
        ) : (
          <CardList>
            {activity.map((row) => (
              <div key={row.id} className="flex items-start gap-3 px-4 py-3">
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
          </CardList>
        )}
      </Section>

      <Section title="Privacy">
        <Card>
          <div className="flex items-start gap-3">
            <ShieldCheck size={16} className="mt-0.5 shrink-0 text-ink-faint" />
            <div className="min-w-0">
              <p className="text-[13.5px] leading-relaxed text-ink-soft">
                Assistants receive only the context they ask for on the request they ask for it.
                Connecting Syla does not send your semester into every conversation.
              </p>
              <p className="mt-2 text-[13px]">
                <Link href="/privacy" className="text-accent-ink hover:text-accent">
                  How Syla handles your data
                </Link>
              </p>
            </div>
          </div>
        </Card>
      </Section>

      <Section
        title="Export"
        description="Everything Syla holds for you, as one JSON file: classes, deadlines, announcements, lecture notes, and this activity log."
      >
        <Card>
          <div className="flex items-start gap-3">
            <Download size={16} className="mt-0.5 shrink-0 text-ink-faint" />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] leading-relaxed text-ink-soft">
                Course files themselves are not included. They belong to your institution and stay
                available in Canvas, so putting a second copy in an export would be a liability
                rather than a service.
              </p>
              {/* A plain anchor, not fetch-and-blob. The endpoint already sets
                  Content-Disposition, and the browser's own download is more
                  reliable than anything reimplemented on top of it. */}
              <a
                href="/api/me/export"
                download
                className="mt-3 inline-flex h-[36px] items-center gap-1.5 rounded-full border border-line bg-card px-4 text-[13px] font-medium text-ink transition hover:bg-surface-2"
              >
                <Download size={13} /> Download my data
              </a>
            </div>
          </div>
        </Card>
      </Section>

      <Section
        title="Leaving"
        description="Deletes your account, every class, every note, and every stored file. Your Canvas account is untouched."
      >
        <DeleteAccount email={account.email} />
      </Section>

      <Section title="Notes">
        <Card>
          <div className="flex items-start gap-3">
            <BookOpen size={16} className="mt-0.5 shrink-0 text-ink-faint" />
            <p className="text-[13px] leading-relaxed text-ink-soft">
              Notes are written the first time you open a lecture, and kept forever afterwards on
              {" "}
              {account.tier === "free" ? "your plan's history limit" : "your plan"}. A re-synced deck
              never costs a second generation.
            </p>
          </div>
        </Card>
      </Section>
    </Page>
  );
}
