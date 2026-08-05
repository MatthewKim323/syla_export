import { notFound } from "next/navigation";
import { AlertTriangle, Check, CircleSlash, Clock } from "lucide-react";
import { isOperator, loadOps, needsAttention, type AccountState } from "@/lib/ops";
import { timeAgo } from "@/lib/queries";

export const dynamic = "force-dynamic";

/**
 * What is broken, across everyone.
 *
 * Exists because a student whose sync fails at 3am tells nobody. They open Syla
 * once, it looks wrong, and they stop. With five users that costs a few days of
 * not knowing; the failure mode is that the account which quietly gave up is
 * indistinguishable from the account that is fine.
 *
 * So the page leads with what is wrong and puts the healthy accounts last. On a
 * good day it is a short page saying nothing is happening, which is the correct
 * shape for a screen somebody opens hoping to see nothing.
 *
 * Operational state only. Sync outcomes, parse failures, staleness. No course
 * content, ever: running the service requires knowing a student's sync failed
 * on eleven files and does not require knowing what is in them.
 */

function Stat({ label, value, tone }: { label: string; value: number; tone?: "bad" | "warn" }) {
  return (
    <div className="card px-4 py-3">
      <div className="label-mono mb-1.5">{label}</div>
      <div
        className={`text-[24px] font-medium tracking-[-0.02em] ${
          tone === "bad" && value > 0
            ? "text-red-700"
            : tone === "warn" && value > 0
              ? "text-amber-800"
              : "text-ink"
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function Row({ account }: { account: AccountState }) {
  const problems: { icon: React.ComponentType<{ size?: number }>; text: string; bad?: boolean }[] = [];
  if (account.badRuns) {
    problems.push({ icon: AlertTriangle, text: `${account.badRuns} failed or partial syncs`, bad: true });
  }
  if (account.neverSynced) problems.push({ icon: CircleSlash, text: "never synced", bad: true });
  if (account.stale) problems.push({ icon: Clock, text: `last synced ${timeAgo(account.lastSyncedAt)}` });
  if (account.backgroundUnknown) {
    problems.push({ icon: CircleSlash, text: "no browser has ever reported a sync schedule", bad: true });
  } else if (account.syncReason && account.syncReason !== "due" && account.syncReason !== "not due yet") {
    problems.push({ icon: CircleSlash, text: `background sync is not running: ${account.syncReason}`, bad: true });
  }
  if (account.failedArtifacts) {
    problems.push({ icon: AlertTriangle, text: `${account.failedArtifacts} files failed to parse` });
  }

  const healthy = problems.length === 0;

  return (
    <div className="flex items-start gap-3 px-4 py-3.5">
      <span
        className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[10px] ${
          healthy
            ? "bg-accent-soft text-accent-ink"
            : account.badRuns || account.neverSynced
              ? "bg-red-100 text-red-800"
              : "bg-amber-100 text-amber-900"
        }`}
      >
        {healthy ? <Check size={14} /> : <AlertTriangle size={14} />}
      </span>

      <div className="min-w-0 flex-1">
        <div className="truncate text-[14px] text-ink">{account.email}</div>
        <div className="mt-0.5 text-[12.5px] text-ink-faint">
          {account.courses} course{account.courses === 1 ? "" : "s"}
          {account.lastSyncedAt && ` · synced ${timeAgo(account.lastSyncedAt)}`}
          {account.accessStatus !== "approved" && ` · ${account.accessStatus}`}
        </div>
        {problems.map((p, i) => (
          <div
            key={i}
            className={`mt-0.5 text-[12.5px] leading-relaxed ${p.bad ? "text-red-800" : "text-amber-800"}`}
          >
            {p.text}
          </div>
        ))}
      </div>

      <span className="label-mono shrink-0 pt-0.5">{account.tier}</span>
    </div>
  );
}

export default async function OpsPage() {
  // A 404 rather than a redirect or a message. A page that says "you are not
  // allowed here" confirms it exists, and there is no reason to tell anyone.
  if (!(await isOperator())) notFound();

  const ops = await loadOps();
  const problems = ops.accounts.filter(needsAttention);
  const healthy = ops.accounts.filter((a) => !needsAttention(a));

  return (
    <div className="mx-auto max-w-4xl px-8 py-12">
      <div className="label-mono mb-3">Operations</div>
      <h1 className="text-[36px] font-medium leading-tight tracking-[-0.02em] text-ink">
        What is broken
      </h1>
      <p className="mt-2 max-w-[46ch] text-[15px] leading-relaxed text-ink-soft">
        {ops.headline ?? "No admitted accounts yet."}
      </p>

      <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Admitted" value={ops.totals.admitted} />
        <Stat label="Syncing" value={ops.totals.syncing} />
        <Stat label="Stopped" value={ops.totals.stale} tone="warn" />
        <Stat label="Never synced" value={ops.totals.neverSynced} tone="bad" />
      </div>

      {ops.failures.length > 0 && (
        <>
          <div className="label-mono mb-3 mt-9">Failures, most widespread first</div>
          <div className="card divide-y divide-[var(--color-line-soft)] p-1">
            {ops.failures.slice(0, 12).map((f, i) => (
              <div key={i} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] leading-relaxed text-ink">{f.reason}</div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-[13px] text-ink">
                    {f.accounts} account{f.accounts === 1 ? "" : "s"}
                  </div>
                  <div className="label-mono">{f.count}×</div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {problems.length > 0 && (
        <>
          <div className="label-mono mb-3 mt-9">Accounts needing attention</div>
          <div className="card divide-y divide-[var(--color-line-soft)] p-1">
            {problems.map((a) => (
              <Row key={a.userId} account={a} />
            ))}
          </div>
        </>
      )}

      {healthy.length > 0 && (
        <>
          <div className="label-mono mb-3 mt-9">Fine</div>
          <div className="card divide-y divide-[var(--color-line-soft)] p-1">
            {healthy.map((a) => (
              <Row key={a.userId} account={a} />
            ))}
          </div>
        </>
      )}

      <p className="mt-8 text-[12.5px] leading-relaxed text-ink-faint">
        Operational state only. This page never shows course material, and nothing here is
        derived from what anyone asked Syla.
      </p>
    </div>
  );
}
