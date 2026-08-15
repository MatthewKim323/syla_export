import { notFound } from "next/navigation";
import { AlertTriangle, Check, CircleSlash, Clock } from "lucide-react";
import {
  isOperator,
  loadAcquisition,
  loadFleet,
  loadOps,
  loadSpend,
  type FleetReport,
  needsAttention,
  type AccountState,
  type AcquisitionReport,
  type SpendReport,
} from "@/lib/ops";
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

function Stat({
  label,
  value,
  tone,
  money,
}: {
  label: string;
  value: number;
  tone?: "bad" | "warn";
  money?: boolean;
}) {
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
        {money ? usd(value) : value}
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

const usd = (n: number) => (n < 0.01 && n > 0 ? "<$0.01" : `$${n.toFixed(2)}`);

/**
 * The extension fleet, in its own words.
 *
 * Each browser reports why it last did or did not background-sync. The
 * refusals a student could fix (signed out, permission revoked, auto-sync
 * off) surface first, because a device in one of those states belongs to a
 * student the proactive product has silently stopped existing for.
 */
function Fleet({ fleet }: { fleet: FleetReport }) {
  const healthy = new Set(["not due yet", "due", "quiet hours"]);
  const attention = fleet.devices.filter((d) => d.reason && !healthy.has(d.reason));
  return (
    <>
      <div className="label-mono mb-3 mt-9">Extension fleet</div>
      <div className="mb-3 flex flex-wrap gap-6">
        <div>
          <div className="text-[22px] font-semibold">{fleet.devices.length}</div>
          <div className="text-[12px] text-ink-faint">devices</div>
        </div>
        <div>
          <div className="text-[22px] font-semibold">{fleet.autoSyncOn}</div>
          <div className="text-[12px] text-ink-faint">auto-sync on</div>
        </div>
        <div>
          <div className={`text-[22px] font-semibold ${fleet.needsAttention ? "text-amber-700" : ""}`}>
            {fleet.needsAttention}
          </div>
          <div className="text-[12px] text-ink-faint">need attention</div>
        </div>
      </div>
      {attention.slice(0, 10).map((d, i) => (
        <div key={i} className="border-t border-line py-2 text-[12.5px]">
          <span className="text-ink">{d.label ?? "Browser"}</span>
          <span className="text-amber-800"> · {d.reason}</span>
          <span className="text-ink-faint">
            {" "}· reported {d.reportedAt ? new Date(d.reportedAt).toLocaleString() : "never"}
          </span>
        </div>
      ))}
    </>
  );
}

/**
 * What the service is spending.
 *
 * Sits above the failure list because it is the one number on this page that
 * can get worse while everything else looks fine. A sync failure announces
 * itself; a bill does not.
 */
function Spend({ spend }: { spend: SpendReport }) {
  const dayFraction = spend.globalDailyCapUsd
    ? spend.todayTotalUsd / spend.globalDailyCapUsd
    : 0;

  return (
    <>
      <div className="label-mono mb-3 mt-9">Spend</div>

      {spend.paidInferenceDisabled && (
        <div className="mb-3 rounded-xl border border-bad-line bg-bad-soft px-4 py-3 text-[13px] leading-relaxed text-bad">
          Paid inference is switched off. Search is answering from keyword
          retrieval only and nothing is being indexed.
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Today" value={spend.todayTotalUsd} money tone={dayFraction >= 0.8 ? "bad" : undefined} />
        <Stat label="This month" value={spend.monthTotalUsd} money />
        <Stat label="Near their cap" value={spend.nearingCap.length} tone="warn" />
      </div>

      <p className="mt-2 text-[12.5px] text-ink-faint">
        Today is against a global ceiling of {usd(spend.globalDailyCapUsd)}. Past it, every
        account is refused until midnight UTC.
      </p>

      {spend.accounts.length > 0 && (
        <div className="card mt-3 divide-y divide-[var(--color-line-soft)] p-1">
          {spend.accounts.slice(0, 10).map((a) => (
            <div key={a.userId} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] text-ink">{a.email}</div>
                <div className="mt-0.5 text-[12.5px] text-ink-faint">
                  {a.tier} · {usd(a.spentUsd)} of {usd(a.capUsd)}
                </div>
              </div>
              {/* The bar is the point. A column of numbers hides the one
                  account that is about to be cut off; a column of bars does
                  not. */}
              <div className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-surface-2">
                <div
                  className={`h-full rounded-full ${
                    a.fraction >= 1 ? "bg-red-600" : a.fraction >= 0.8 ? "bg-amber-500" : "bg-accent"
                  }`}
                  style={{ width: `${Math.min(100, Math.round(a.fraction * 100))}%` }}
                />
              </div>
              <span className="w-10 shrink-0 text-right text-[12.5px] tabular-nums text-ink-soft">
                {Math.round(a.fraction * 100)}%
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

/**
 * Where people came from and how far they got.
 *
 * The table that decides who gets paid again. Ordered by visitors because that
 * is the question asked first, but the column that matters is `activated`: a
 * creator who sends a thousand people who never see the product work has cost
 * money and produced nothing.
 *
 * `connected -> activated` is called out on its own because it is the number
 * that says whether the problem is marketing or product. If it is bad, buying
 * more traffic is buying a more expensive way to discover that.
 */
function Acquisition({ data }: { data: AcquisitionReport }) {
  const o = data.overall;

  return (
    <>
      <div className="label-mono mb-3 mt-9">Acquisition</div>

      {o.visitors === 0 ? (
        <p className="text-[13px] leading-relaxed text-ink-faint">
          No visitors recorded yet. Send someone a link with{" "}
          <code className="rounded bg-surface-2 px-1.5 py-0.5">?ref=their_code</code> and they
          will appear here.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Visitors" value={o.visitors} />
            <Stat label="Signed up" value={o.signups} />
            <Stat label="Activated" value={o.activated} />
            <Stat label="Subscribed" value={o.subscribed} />
          </div>

          <p className="mt-2 text-[12.5px] leading-relaxed text-ink-faint">
            {data.connectedNeverActivated > 0 ? (
              <>
                <span className="text-amber-800">
                  {data.connectedNeverActivated} connected an assistant and never got an answer.
                </span>{" "}
                That gap is an onboarding problem, and more traffic makes it more expensive to
                find.
              </>
            ) : (
              <>Everyone who connected an assistant has seen it work.</>
            )}
          </p>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[36rem] text-[13px]">
              <thead>
                <tr className="border-b border-line text-left">
                  {["Source", "Visitors", "Signups", "Synced", "Connected", "Activated", "Paid", "Visitor → paid"].map(
                    (h) => (
                      <th key={h} className="label-mono px-2 py-2 font-normal first:pl-0">
                        {h}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-line-soft)]">
                {data.creators.map((c) => (
                  <tr key={c.ref}>
                    <td className="px-2 py-2 pl-0 text-ink">{c.ref}</td>
                    <td className="px-2 py-2 tabular-nums text-ink-soft">{c.visitors}</td>
                    <td className="px-2 py-2 tabular-nums text-ink-soft">{c.signups}</td>
                    <td className="px-2 py-2 tabular-nums text-ink-soft">{c.synced}</td>
                    <td className="px-2 py-2 tabular-nums text-ink-soft">{c.connected}</td>
                    {/* The column to read. Everything left of it is setup. */}
                    <td className="px-2 py-2 tabular-nums font-medium text-ink">{c.activated}</td>
                    <td className="px-2 py-2 tabular-nums text-ink">{c.subscribed}</td>
                    <td className="px-2 py-2 tabular-nums text-ink-soft">
                      {c.visitors ? pct(c.rates.visitorToPaid) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

export default async function OpsPage() {
  // A 404 rather than a redirect or a message. A page that says "you are not
  // allowed here" confirms it exists, and there is no reason to tell anyone.
  if (!(await isOperator())) notFound();

  const [ops, spend, acquisition, fleet] = await Promise.all([
    loadOps(),
    loadSpend(),
    loadAcquisition(),
    loadFleet(),
  ]);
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

      <Acquisition data={acquisition} />

      <Spend spend={spend} />
      <Fleet fleet={fleet} />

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
