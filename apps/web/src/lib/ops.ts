import "server-only";
import {
  funnelRates,
  limitsFor,
  revenuePerVisitor,
  SUBSCRIPTION_PLANS,
  type FunnelRates,
  type Tier,
} from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * What is broken, across everyone.
 *
 * The health page answers "is Syla working for me" through the user-scoped
 * client, which is right and also means that when a student's sync fails at
 * 3am the only person who can see it is the one who has already stopped
 * trusting the product. With five users the gap between that and a text message
 * is a few days. With fifty it is silence, and the student who quietly gave up
 * looks exactly like the student who is fine.
 *
 * So this reads across accounts on the admin client, gated on `is_operator`.
 * Deliberately not a relaxed RLS policy: widening a security boundary to make a
 * dashboard convenient is how a dashboard becomes a leak.
 *
 * It reports operational state and never course content. Knowing that a
 * student's sync failed on eleven files is what running the service requires;
 * knowing what is in those files is not, and the privacy policy says nobody
 * reads their material.
 */

/** Past this with no sync, an account has probably stopped rather than paused. */
const STALE_DAYS = 10;

/** How far back failures are worth looking at. */
const WINDOW_DAYS = 14;

export interface AccountState {
  userId: string;
  email: string;
  tier: string;
  accessStatus: string;
  courses: number;
  /** Null when they have never synced, which is its own signal. */
  lastSyncedAt: string | null;
  /** Failed or partial runs in the window. */
  badRuns: number;
  /** Artifacts that failed to parse, ever. */
  failedArtifacts: number;
  /** Nothing in STALE_DAYS, having previously synced. */
  stale: boolean;
  /** Never synced at all, having been admitted. */
  neverSynced: boolean;
  /**
   * Why their browser last declined to sync, if it said.
   *
   * The single most important field on this page under a proactive product. A
   * student whose auto-sync is off is a student Syla cannot help at all, and
   * without this they look identical to one it is working for.
   */
  syncReason: string | null;
  /** No browser has ever reported a scheduling decision. */
  backgroundUnknown: boolean;
}

/** What one account has cost this month, against what it is allowed to cost. */
export interface AccountSpend {
  userId: string;
  email: string;
  tier: string;
  spentUsd: number;
  capUsd: number;
  /** 0 to 1+. Past 1 the account is being refused. */
  fraction: number;
}

export interface SpendReport {
  /** Every account's inference spend this calendar month, biggest first. */
  accounts: AccountSpend[];
  monthTotalUsd: number;
  todayTotalUsd: number;
  globalDailyCapUsd: number;
  /** Accounts at or past 80% of their own ceiling. The ones to look at. */
  nearingCap: AccountSpend[];
  /** Whether paid inference is currently switched off. */
  paidInferenceDisabled: boolean;
}

/** One creator's cohort, from arrival to revenue. */
export interface CreatorRow {
  ref: string;
  visitors: number;
  signups: number;
  synced: number;
  connected: number;
  activated: number;
  subscribed: number;
  rates: FunnelRates;
  /** Null until somebody subscribes: zero would read as failure, not as "too early". */
  revenuePerVisitorUsd: number | null;
  firstSeen: string | null;
  lastSeen: string | null;
}

export interface AcquisitionReport {
  creators: CreatorRow[];
  /** Every visitor, however they arrived. The rates to compare a creator against. */
  overall: CreatorRow;
  /**
   * The gap between doing all the setup and ever seeing it work.
   *
   * Named separately because it is the number that decides whether the problem
   * is marketing or product. If people connect an assistant and never activate,
   * more traffic just buys a more expensive way to find that out.
   */
  connectedNeverActivated: number;
}

export interface OpsReport {
  accounts: AccountState[];
  /** Distinct failure messages, most common first. The list of what to fix. */
  failures: { reason: string; count: number; accounts: number }[];
  totals: {
    accounts: number;
    admitted: number;
    syncing: number;
    stale: number;
    neverSynced: number;
  };
  /** One line, or null when there is genuinely nothing wrong. */
  headline: string | null;
}

/** Whether the signed-in account may read across accounts. */
export async function isOperator(): Promise<boolean> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;

  const admin = createAdminClient();
  const { data } = await admin
    .from("users")
    .select("is_operator")
    .eq("auth_user_id", user.id)
    .maybeSingle();

  return data?.is_operator === true;
}

/**
 * What the service is spending, next to everything else that is going wrong.
 *
 * The ceilings landed before this did, which made them invisible: an account
 * could walk up to its cap and get refused with the first anyone knew about it
 * being the student saying Syla stopped answering. A limit you cannot watch
 * approach is half a control, and the half that is missing is the useful one.
 *
 * Money only. No queries, no course content, nothing about what anyone asked.
 */
export async function loadSpend(now: number = Date.now()): Promise<SpendReport> {
  const admin = createAdminClient();
  const at = new Date(now);
  const monthStart = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1)).toISOString();
  const dayStart = new Date(
    Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate())
  ).toISOString();

  const [{ data: rows }, { data: users }] = await Promise.all([
    admin.from("usage_costs").select("user_id, cost_usd, occurred_at").gte("occurred_at", monthStart),
    admin.from("users").select("id, email, tier"),
  ]);

  const byUser = new Map<string, number>();
  let monthTotalUsd = 0;
  let todayTotalUsd = 0;
  for (const r of rows ?? []) {
    const usd = Number(r.cost_usd);
    monthTotalUsd += usd;
    if ((r.occurred_at as string) >= dayStart) todayTotalUsd += usd;
    byUser.set(r.user_id as string, (byUser.get(r.user_id as string) ?? 0) + usd);
  }

  const accounts: AccountSpend[] = (users ?? [])
    .map((u) => {
      const tier = (u.tier ?? "free") as Tier;
      const capUsd = limitsFor(tier).monthlySpendCapUsd;
      const spentUsd = byUser.get(u.id as string) ?? 0;
      return {
        userId: u.id as string,
        email: u.email as string,
        tier,
        spentUsd: Number(spentUsd.toFixed(4)),
        capUsd,
        fraction: capUsd > 0 ? spentUsd / capUsd : 0,
      };
    })
    .filter((a) => a.spentUsd > 0)
    .sort((a, b) => b.spentUsd - a.spentUsd);

  return {
    accounts,
    monthTotalUsd: Number(monthTotalUsd.toFixed(4)),
    todayTotalUsd: Number(todayTotalUsd.toFixed(4)),
    globalDailyCapUsd: Number(process.env.SYLA_GLOBAL_DAILY_CAP_USD ?? 50),
    // 80% rather than 100%, because the point is to look before it bites.
    nearingCap: accounts.filter((a) => a.fraction >= 0.8),
    paidInferenceDisabled: process.env.SYLA_DISABLE_PAID_INFERENCE === "1",
  };
}

/**
 * Which creator actually produced subscribers.
 *
 * The question the marketing budget turns on, and the one no data anywhere
 * could answer before the funnel existed. Views are not an answer.
 *
 * Read straight from `funnel_events` rather than the `creator_funnel` view,
 * because this needs the same counts twice: once per creator and once overall,
 * and the comparison between them is the point. A creator whose visitors
 * activate at half the site average has an audience problem; one whose
 * visitors activate at twice it deserves the rest of the budget.
 */
export async function loadAcquisition(): Promise<AcquisitionReport> {
  const admin = createAdminClient();

  const { data: rows } = await admin
    .from("funnel_events")
    .select("visitor_id, user_id, event, ref, occurred_at")
    .order("occurred_at", { ascending: true });

  /*
   * Grouped by person, and the person is not the visitor.
   *
   * A cookie identifies somebody until they have an account. After that, events
   * arrive from an extension or a Stripe webhook with no cookie at all and are
   * filed under a synthetic visitor. Those are the same human under two ids, so
   * the key has to be the account wherever one exists and the cookie only until
   * it does. `claimVisitor` backfills `user_id` onto the anonymous rows at
   * signup, which is what lets one key span both halves.
   *
   * Then attribution is resolved once per person from their earliest attributed
   * event, rather than read off each row. `ref` is only ever set while the
   * referral is still in hand, so reading it per row files every signup,
   * activation and subscription under "(direct)" and guarantees that the single
   * number this page exists to produce reads zero for every creator.
   *
   * This mirrors the `creator_funnel` view exactly. Two implementations of the
   * same question that disagree is worse than either one being wrong.
   */
  const personOf = (row: { user_id: unknown; visitor_id: unknown }) =>
    (row.user_id as string | null) ?? (row.visitor_id as string);

  const firstRef = new Map<string, string>();
  for (const row of rows ?? []) {
    const ref = row.ref as string | null;
    if (!ref) continue;
    const person = personOf(row);
    // Rows arrive oldest first, so the first one seen is first touch.
    if (!firstRef.has(person)) firstRef.set(person, ref);
  }

  const byRef = new Map<string, Map<string, Set<string>>>();
  const seen = new Map<string, { first: string; last: string }>();
  const overall = new Map<string, Set<string>>();

  const bump = (bucket: Map<string, Set<string>>, event: string, person: string) => {
    let set = bucket.get(event);
    if (!set) bucket.set(event, (set = new Set()));
    set.add(person);
  };

  for (const row of rows ?? []) {
    const person = personOf(row);
    const ref = firstRef.get(person) ?? "(direct)";
    const event = row.event as string;

    if (!byRef.has(ref)) byRef.set(ref, new Map());
    bump(byRef.get(ref)!, event, person);
    bump(overall, event, person);

    const at = row.occurred_at as string;
    const window = seen.get(ref);
    if (!window) seen.set(ref, { first: at, last: at });
    else {
      if (at < window.first) window.first = at;
      if (at > window.last) window.last = at;
    }
  }

  const monthly = SUBSCRIPTION_PLANS.monthly.priceCents;

  const toRow = (
    ref: string,
    bucket: Map<string, Set<string>>,
    window?: { first: string; last: string }
  ): CreatorRow => {
    const n = (event: string) => bucket.get(event)?.size ?? 0;
    const counts = {
      visitors: n("landing_view"),
      signups: n("signup_completed"),
      synced: n("course_synced"),
      connected: n("assistant_connected"),
      activated: n("activated"),
      subscribed: n("subscription_created"),
    };
    return {
      ref,
      ...counts,
      rates: funnelRates(counts),
      revenuePerVisitorUsd: revenuePerVisitor(counts, monthly),
      firstSeen: window?.first ?? null,
      lastSeen: window?.last ?? null,
    };
  };

  const creators = [...byRef.entries()]
    .map(([ref, bucket]) => toRow(ref, bucket, seen.get(ref)))
    .sort((a, b) => b.visitors - a.visitors);

  const overallRow = toRow("all", overall);

  return {
    creators,
    overall: overallRow,
    connectedNeverActivated: Math.max(0, overallRow.connected - overallRow.activated),
  };
}

export interface FleetDevice {
  label: string | null;
  lastSeenAt: string | null;
  /** The scheduler's own words for why it last did or did not sync. */
  reason: string | null;
  reportedAt: string | null;
  autoSync: boolean | null;
}

export interface FleetReport {
  devices: FleetDevice[];
  /** Devices whose last report is a refusal a student would want fixed. */
  needsAttention: number;
  autoSyncOn: number;
}

/**
 * The extension fleet, as it reports itself.
 *
 * Every browser records why it last did or did not sync and ships that reason
 * here (reportSyncState in background.js), which is the only visibility that
 * exists into code running on machines we will never see. A public launch
 * without this page is flying blind: fifty students whose auto-sync silently
 * stopped look identical to fifty students it is working for.
 */
export async function loadFleet(): Promise<FleetReport> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("devices")
    .select("label, last_seen_at, sync_state")
    .order("last_seen_at", { ascending: false, nullsFirst: false })
    .limit(200);

  const devices: FleetDevice[] = (data ?? []).map((d) => {
    const state = (d.sync_state ?? null) as {
      reason?: string;
      at?: string;
      autoSync?: boolean;
    } | null;
    return {
      label: d.label as string | null,
      lastSeenAt: d.last_seen_at as string | null,
      reason: state?.reason ?? null,
      reportedAt: state?.at ?? null,
      autoSync: state?.autoSync ?? null,
    };
  });

  // "not due yet", "due", and "quiet hours" are the schedule working. The
  // rest — signed out, permission revoked, paused, auto-sync off — are states
  // a student would fix if they knew about them.
  const healthy = new Set(["not due yet", "due", "quiet hours"]);
  const needsAttention = devices.filter(
    (d) => d.reason != null && !healthy.has(d.reason)
  ).length;

  return {
    devices,
    needsAttention,
    autoSyncOn: devices.filter((d) => d.autoSync === true).length,
  };
}

export async function loadOps(now: number = Date.now()): Promise<OpsReport> {
  const admin = createAdminClient();
  const since = new Date(now - WINDOW_DAYS * 86_400_000).toISOString();

  const [{ data: users }, { data: runs }, { data: courses }, { data: devices }, { data: failed }] = await Promise.all([
    admin.from("users").select("id, email, tier, access_status"),
    admin
      .from("sync_runs")
      .select("user_id, status, error, warnings, started_at")
      .gte("started_at", since),
    admin.from("courses").select("id, user_id, last_synced_at"),
    admin.from("devices").select("user_id, sync_state, last_seen_at"),
    admin
      .from("artifacts")
      .select("user_id, parse_error")
      .eq("parse_status", "failed"),
  ]);

  const byUser = new Map<string, AccountState>();
  for (const u of users ?? []) {
    byUser.set(u.id as string, {
      userId: u.id as string,
      email: u.email as string,
      tier: u.tier as string,
      accessStatus: u.access_status as string,
      courses: 0,
      lastSyncedAt: null,
      badRuns: 0,
      failedArtifacts: 0,
      stale: false,
      neverSynced: false,
      syncReason: null,
      backgroundUnknown: true,
    });
  }

  for (const c of courses ?? []) {
    const acct = byUser.get(c.user_id as string);
    if (!acct) continue;
    acct.courses += 1;
    const at = c.last_synced_at as string | null;
    if (at && (!acct.lastSyncedAt || at > acct.lastSyncedAt)) acct.lastSyncedAt = at;
  }

  // Most recent report wins: a student with two browsers is syncing if either
  // of them is, so the healthiest answer is the true one.
  for (const d of devices ?? []) {
    const acct = byUser.get(d.user_id as string);
    const state = d.sync_state as { reason?: string; at?: string } | null;
    if (!acct || !state?.reason) continue;
    acct.backgroundUnknown = false;
    const better = state.reason === "due" || state.reason === "not due yet";
    if (!acct.syncReason || better) acct.syncReason = state.reason;
  }

  // Grouped by message rather than by run, because the useful question is
  // "what is going wrong" and a single broken institution produces one cause
  // and many runs.
  const reasons = new Map<string, { count: number; accounts: Set<string> }>();
  for (const r of runs ?? []) {
    if (r.status !== "failed" && r.status !== "partial") continue;
    const acct = byUser.get(r.user_id as string);
    if (acct) acct.badRuns += 1;

    // Warnings carry the detail; the status carries none. A run that says only
    // "partial" is what this page existed to explain and could not, so the
    // warnings are what get grouped and the bare status is the fallback.
    const detail = ((r.warnings as string[] | null) ?? []).filter(
      (w) => !/files reached through modules/i.test(w)
    );
    const messages = detail.length
      ? detail
      : [(r.error as string | null) ?? `${r.status} with no message`];

    for (const m of messages) {
      const reason = normalizeReason(m);
      const entry = reasons.get(reason) ?? { count: 0, accounts: new Set<string>() };
      entry.count += 1;
      entry.accounts.add(r.user_id as string);
      reasons.set(reason, entry);
    }
  }

  for (const a of failed ?? []) {
    const acct = byUser.get(a.user_id as string);
    if (acct) acct.failedArtifacts += 1;
    const reason = normalizeReason((a.parse_error as string | null) ?? "parse failed with no message");
    const entry = reasons.get(reason) ?? { count: 0, accounts: new Set<string>() };
    entry.count += 1;
    entry.accounts.add(a.user_id as string);
    reasons.set(reason, entry);
  }

  const staleCutoff = new Date(now - STALE_DAYS * 86_400_000).toISOString();
  for (const acct of byUser.values()) {
    if (acct.accessStatus !== "approved") continue;
    if (!acct.lastSyncedAt) acct.neverSynced = acct.courses > 0 || acct.courses === 0;
    else acct.stale = acct.lastSyncedAt < staleCutoff;
  }

  const accounts = [...byUser.values()].sort(
    (a, b) =>
      // Problems first, then by how recently they were seen. An operator opens
      // this to find what is wrong, not to browse a user list.
      score(b) - score(a) || (b.lastSyncedAt ?? "").localeCompare(a.lastSyncedAt ?? "")
  );

  const failures = [...reasons.entries()]
    .map(([reason, v]) => ({ reason, count: v.count, accounts: v.accounts.size }))
    .sort((a, b) => b.accounts - a.accounts || b.count - a.count);

  const admitted = accounts.filter((a) => a.accessStatus === "approved");
  const totals = {
    accounts: accounts.length,
    admitted: admitted.length,
    syncing: admitted.filter((a) => a.lastSyncedAt && !a.stale).length,
    stale: admitted.filter((a) => a.stale).length,
    neverSynced: admitted.filter((a) => a.neverSynced).length,
  };

  return { accounts, failures, totals, headline: headlineFor(totals, failures) };
}

/**
 * Whether this account needs a human to look at it.
 *
 * Exported so the page cannot drift from the ranking. The first version of the
 * page filtered on a hand-written list of fields, so adding the schedule check
 * put an account with a dead background sync into the "Fine" list with a red
 * line printed inside it.
 */
export function needsAttention(a: AccountState): boolean {
  return score(a) > 0;
}

/** A dead background schedule outranks a parse failure: one is the product not working. */
function score(a: AccountState): number {
  const scheduleDead =
    a.backgroundUnknown || (a.syncReason !== null && a.syncReason !== "due" && a.syncReason !== "not due yet");
  return (
    (scheduleDead ? 8 : 0) +
    (a.badRuns > 0 ? 4 : 0) +
    (a.neverSynced ? 3 : 0) +
    (a.stale ? 2 : 0) +
    (a.failedArtifacts > 0 ? 1 : 0)
  );
}

/**
 * Collapse messages that differ only by their specifics.
 *
 * "HTTP 403 on /courses/123/files" and the same for course 456 are one problem
 * with one fix, and listing them separately turns the most common failure into
 * the least visible one.
 */
function normalizeReason(raw: string): string {
  return raw
    .replace(/\b\d{4,}\b/g, "N")
    .replace(/https?:\/\/\S+/g, "URL")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

function headlineFor(
  totals: OpsReport["totals"],
  failures: OpsReport["failures"]
): string | null {
  if (!totals.admitted) return null;

  const problems: string[] = [];
  if (totals.neverSynced) problems.push(`${totals.neverSynced} never synced`);
  if (totals.stale) problems.push(`${totals.stale} stopped syncing`);

  if (!problems.length && !failures.length) {
    return `${totals.admitted} admitted, all syncing, nothing failing.`;
  }

  const lead = problems.length
    ? `${totals.syncing} of ${totals.admitted} syncing: ${problems.join(", ")}.`
    : `${totals.admitted} admitted and syncing.`;

  // The most common failure is named in the headline rather than left to be
  // found, because the whole point is that nobody scrolls a page they opened
  // hoping to see nothing.
  const worst = failures[0];
  return worst
    ? `${lead} Most common failure: ${worst.reason} (${worst.accounts} account${worst.accounts === 1 ? "" : "s"}).`
    : lead;
}
