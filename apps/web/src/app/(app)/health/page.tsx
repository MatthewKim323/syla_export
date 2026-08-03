import Link from "next/link";
import { FileText, Layers, RefreshCw, ShieldCheck } from "lucide-react";
import { PARSE_STATUS, SYNC_STATUS, meaning } from "@syla/core";
import { loadHealth } from "@/lib/health";
import { getAccount, timeAgo } from "@/lib/queries";
import {
  Card,
  CardList,
  Empty,
  EmptyLine,
  Notice,
  Page,
  PageHeader,
  Section,
  Stat,
  StatusChip,
} from "@/components/ui";

export const dynamic = "force-dynamic";

/**
 * Is Syla working.
 *
 * This is where the counts went when the semester page stopped opening with
 * them. They are the right numbers for a student who doubts the product and the
 * wrong ones for a student planning their week, and the difference is which
 * screen they live on.
 *
 * The rule for this page: nothing is reported that cannot be acted on or
 * explained. A failure without a reason is decoration, and a number without a
 * link is a claim.
 */
export default async function HealthPage() {
  const [health, account] = await Promise.all([loadHealth(), getAccount()]);
  const { totals } = health;

  const searchable = totals.chunks > 0 ? Math.round((totals.embedded / totals.chunks) * 100) : 100;

  return (
    <Page>
      <PageHeader
        eyebrow="Health"
        title="What Syla has, and what it could not read"
        description="Every number here is counted in the database rather than tallied from a page of rows, so it does not quietly stop going up."
      />

      {health.courses.length === 0 ? (
        <Empty icon={ShieldCheck} title="Nothing to check yet" action={{ href: "/connect", label: "Connect a class" }}>
          Once a class syncs, this page shows what was collected, what could not be read, and what
          to do about it.
        </Empty>
      ) : (
        <>
          <Section>
            <div className="grid gap-3 sm:grid-cols-3">
              <Stat
                label="Materials"
                value={totals.materials.toLocaleString()}
                icon={FileText}
                href="/courses"
                hint="Files an assistant can search"
              />
              <Stat
                label="Chunks indexed"
                value={totals.chunks.toLocaleString()}
                icon={Layers}
                href="/courses"
                hint={`${searchable}% searchable`}
              />
              <Stat
                label="Could not read"
                value={totals.failed.toLocaleString()}
                icon={RefreshCw}
                href="#failures"
                hint={totals.failed ? "Retryable below" : "Nothing failed"}
              />
            </div>
          </Section>

          {totals.unembedded > 0 && (
            <Section>
              {/* No retry button here on purpose. Indexing is a cost-bearing
                  path authenticated by device token, so a browser session
                  cannot start it, and a button that quietly does nothing is
                  worse than saying who can. */}
              <Notice title={`${totals.unembedded.toLocaleString()} chunks are not searchable yet`}>
                Syla holds this text but has not embedded it, so an assistant can find it by keyword
                and not by meaning. Indexing resumes the next time the extension syncs: open Canvas
                in the browser you connected. It picks up where it left off.
              </Notice>
            </Section>
          )}

          <Section title="By class">
            <CardList>
              {health.courses.map((c) => {
                // Stated as a sentence rather than six numbers in a row. The
                // question a student has is "is this class fine", and a table
                // makes them work that out for themselves.
                const notes: string[] = [];
                if (c.pending) notes.push(`${c.pending} waiting`);
                if (c.skipped) notes.push(`${c.skipped} skipped`);
                if (c.failed) notes.push(`${c.failed} unreadable`);
                if (c.unembedded) notes.push(`${c.unembedded} chunks unindexed`);

                return (
                  <div key={c.courseId} className="flex items-center gap-4 px-4 py-3.5">
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/courses/${c.courseId}`}
                        className="text-[14px] font-medium text-ink hover:text-accent-ink"
                      >
                        {c.code ?? c.name}
                      </Link>
                      <p className="mt-0.5 text-[12.5px] text-ink-soft">
                        {c.materials.toLocaleString()} materials, {c.chunks.toLocaleString()} chunks
                        {notes.length > 0 && ` · ${notes.join(", ")}`}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="text-[12px] text-ink-faint">{timeAgo(c.lastSyncedAt)}</span>
                    </div>
                  </div>
                );
              })}
            </CardList>
          </Section>

          <Section
            title="Recent syncs"
            description="A sync is partly complete when material was lost, not when it merely had something to say."
          >
            {health.runs.length === 0 ? (
              <EmptyLine>
                No sync has run yet. The extension syncs when you open Canvas with it signed in.
              </EmptyLine>
            ) : (
              <CardList>
                {health.runs.map((run) => {
                  const state = meaning(SYNC_STATUS, run.status);
                  const counts = run.counts
                    ? Object.entries(run.counts)
                        .filter(([, v]) => Number(v) > 0)
                        .map(([k, v]) => `${v} ${k}`)
                        .join(", ")
                    : null;
                  return (
                    <div key={run.id} className="flex items-start gap-3 px-4 py-3.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[13.5px] text-ink">
                            {run.courseCode ?? "All classes"}
                          </span>
                          <StatusChip table={SYNC_STATUS} value={run.status} />
                        </div>
                        {(counts || state.detail || run.error) && (
                          <p className="mt-1 text-[12.5px] leading-relaxed text-ink-soft">
                            {run.error ?? counts ?? state.detail}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 text-[12px] text-ink-faint">
                        {timeAgo(run.startedAt)}
                      </span>
                    </div>
                  );
                })}
              </CardList>
            )}
          </Section>

          <Section
            title="Could not be read"
            description="Reached and downloaded, but the text could not be extracted. Everything else in the class is unaffected."
          >
            <div id="failures" />
            {health.failures.length === 0 ? (
              <EmptyLine>
                Nothing failed to parse. Files Syla deliberately skips, like datasets and archives,
                are listed on each class page with the reason.
              </EmptyLine>
            ) : (
              <CardList>
                {health.failures.map((f) => (
                  <div key={f.id} className="flex items-start gap-3 px-4 py-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] text-ink">{f.title}</p>
                      <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-soft">
                        {f.courseCode ? `${f.courseCode} · ` : ""}
                        {/* The stored parse error, verbatim. A student cannot
                            act on "failed" and can act on "password protected". */}
                        {f.reason ?? meaning(PARSE_STATUS, "failed").detail}
                      </p>
                    </div>
                    <Link
                      href={`/courses/${f.courseId}`}
                      className="shrink-0 text-[12.5px] text-accent-ink hover:text-accent"
                    >
                      Open class
                    </Link>
                  </div>
                ))}
              </CardList>
            )}
          </Section>

          {account && (
            <Section title="Plan">
              <Card>
                <p className="text-[13px] leading-relaxed text-ink-soft">
                  You are on {account.tier === "free" ? "Free" : "Pro"}, which syncs up to{" "}
                  {account.limits.activeCourses} classes and indexes files up to{" "}
                  {account.limits.maxFileMb}MB.{" "}
                  <Link href="/connections" className="text-accent-ink hover:text-accent">
                    Manage plan
                  </Link>
                </p>
              </Card>
            </Section>
          )}
        </>
      )}
    </Page>
  );
}
