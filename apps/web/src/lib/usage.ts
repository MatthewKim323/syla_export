import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { limitsFor, type Tier } from "@syla/core";

/**
 * Record what a student actually cost.
 *
 * The $8 price was modelled from one corpus: $0.34 to ingest two courses,
 * $0.0002 a query. Reasonable estimates, and pricing built on estimates is only
 * right by accident. This turns the model into a measurement before there is
 * anyone to be wrong about.
 *
 * Deliberately best-effort. A failure to record spend must never fail the
 * operation that spent it: a student whose sync breaks because an analytics
 * insert timed out has been failed twice over. The cost of that choice is that
 * the table can undercount during an outage, which is the right direction to be
 * wrong in, since it is a business metric and not a bill.
 */

export type Operation = "embed" | "contextualize" | "rerank" | "expand";

export async function recordUsage(
  admin: SupabaseClient,
  usage: {
    userId: string;
    operation: Operation;
    model: string;
    inputTokens?: number;
    outputTokens?: number;
    costUsd: number;
  }
): Promise<void> {
  // Zero-cost calls are real events but carry no signal, and writing one per
  // idle sync would bury the rows that matter.
  if (!usage.costUsd) return;

  try {
    await admin.from("usage_costs").insert({
      user_id: usage.userId,
      operation: usage.operation,
      model: usage.model,
      input_tokens: usage.inputTokens ?? 0,
      output_tokens: usage.outputTokens ?? 0,
      cost_usd: usage.costUsd,
    });
  } catch {
    // Swallowed on purpose. See above.
  }
}

/**
 * Everything Syla is willing to spend on inference in a day, across everybody.
 *
 * The per-tier cap bounds one account. This bounds the case the per-tier cap
 * cannot see: a hundred accounts each behaving, or a hundred accounts created
 * to abuse, or one bug in a client shipped to everyone at once. Without it the
 * ceiling is per-user times however many users exist, which is not a ceiling.
 *
 * Generous against real usage and cheap against a bad day. Raise it when the
 * pilot says what a normal day actually costs, not before.
 */
const GLOBAL_DAILY_CAP_USD = Number(process.env.SYLA_GLOBAL_DAILY_CAP_USD ?? 50);

/**
 * Whether paid inference is switched off entirely.
 *
 * The break-glass control. Read here and again inside every provider call, so
 * flipping it stops spending whether or not a route remembered to ask.
 */
export function paidInferenceDisabled(): boolean {
  return process.env.SYLA_DISABLE_PAID_INFERENCE === "1";
}

/**
 * Spend sums are cached briefly per instance.
 *
 * Otherwise every embedding batch pays for an aggregate over `usage_costs`,
 * which is a real query on the hot path to answer a question whose answer moves
 * by fractions of a cent between calls.
 *
 * The cost of the cache is a bounded overshoot: at most one TTL of spending per
 * warm instance beyond the cap. At the rate limits above, a minute of the most
 * expensive route is a few cents against a cap measured in dollars, which is
 * the right place to be imprecise. A ceiling that is approximately right and
 * always present beats an exact one nobody can afford to check.
 */
const SPEND_TTL_MS = 60_000;
const spendCache = new Map<string, { at: number; usd: number }>();

async function cachedSum(
  admin: SupabaseClient,
  key: string,
  since: string,
  userId?: string,
  kind?: SpendKind
): Promise<number> {
  const hit = spendCache.get(key);
  const now = Date.now();
  if (hit && now - hit.at < SPEND_TTL_MS) return hit.usd;

  let query = admin.from("usage_costs").select("cost_usd").gte("occurred_at", since);
  if (userId) query = query.eq("user_id", userId);
  // Split by what the money was spent on. `embed` and `contextualize` build the
  // index; `rerank` answers a question. Summing them together is what made one
  // ceiling govern two unrelated things.
  if (kind === "indexing") query = query.in("operation", INDEXING_OPERATIONS);
  else if (kind === "query") query = query.not("operation", "in", `(${INDEXING_OPERATIONS.join(",")})`);

  const { data, error } = await query;
  if (error) {
    // Fail open, for the same reason the limiter does: every path that spends
    // also writes rows, so a database that cannot answer this is a database
    // that is about to stop the work anyway. Refusing here would turn an
    // outage into a second, more confusing outage.
    console.error("[usage] could not read spend, allowing", { key, detail: error.message });
    return 0;
  }

  const usd = (data ?? []).reduce((n, r) => n + Number(r.cost_usd), 0);
  if (spendCache.size > 5_000) spendCache.clear();
  spendCache.set(key, { at: now, usd });
  return usd;
}

export interface SpendDecision {
  allowed: boolean;
  /** Which ceiling stopped it, for the error the caller returns. */
  reason?: "disabled" | "account_cap" | "global_cap";
  spentUsd?: number;
  capUsd?: number;
}

/**
 * Which budget an operation draws from.
 *
 * Indexing and querying are metered separately because their cost shapes have
 * nothing in common. Indexing happens once per course, is front-loaded, and is
 * already bounded by `maxArtifactsPerCourse`. Querying recurs every month for
 * as long as somebody subscribes and is bounded by nothing structural.
 *
 * Governing both with one monthly number is what forced the Pro ceiling up to
 * $7.00 against a $7.99 price: it had to be large enough to index eight courses
 * in a single month, which meant it also permitted that much *querying* every
 * month forever. Twelve percent gross margin, from one variable doing two jobs.
 */
export type SpendKind = "indexing" | "query";

const INDEXING_OPERATIONS: Operation[] = ["embed", "contextualize"];

/**
 * Whether this account may spend money right now.
 *
 * Call before anything that reaches a provider. `usage_costs` has recorded
 * every paid call since the day it was added and nothing ever read it to refuse
 * one, which meant the spend controls were a measurement rather than a control:
 * the numbers were right and the bill was still unbounded.
 *
 * Three gates, cheapest first. The switch is free, the account cap is usually a
 * cache read, and the global sum is the only one that can touch more than one
 * account's rows.
 */
export async function checkSpend(
  admin: SupabaseClient,
  userId: string,
  tier: Tier,
  kind: SpendKind = "query"
): Promise<SpendDecision> {
  if (paidInferenceDisabled()) return { allowed: false, reason: "disabled" };

  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const dayStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  ).toISOString();

  const limits = limitsFor(tier);

  /*
   * Indexing is budgeted per course, not per month.
   *
   * A student who connects their whole term in week one must not be throttled
   * halfway through onboarding, and the same student must not then be entitled
   * to that much spending every month forever. So the ceiling scales with how
   * many courses they are allowed to hold, and it is the one number that has to
   * absorb the front-loaded cost.
   *
   * Querying uses the monthly ceiling, because that is the cost that actually
   * recurs and therefore the one that decides gross margin.
   */
  const cap =
    kind === "indexing"
      ? limits.indexingCapUsdPerCourse * limits.activeCourses
      : limits.monthlyQueryCapUsd;

  const key = `user:${userId}:${kind}:${monthStart}`;
  const spent = await cachedSum(admin, key, monthStart, userId, kind);
  if (spent >= cap) {
    return { allowed: false, reason: "account_cap", spentUsd: spent, capUsd: cap };
  }

  const globalSpent = await cachedSum(admin, `global:${dayStart}`, dayStart);
  if (globalSpent >= GLOBAL_DAILY_CAP_USD) {
    return {
      allowed: false,
      reason: "global_cap",
      spentUsd: globalSpent,
      capUsd: GLOBAL_DAILY_CAP_USD,
    };
  }

  return { allowed: true, spentUsd: spent, capUsd: cap };
}

/**
 * Forget a cached sum, so the next check re-reads it.
 *
 * Called after a large spend so an expensive request is reflected immediately
 * rather than at the end of the TTL, which is what keeps the overshoot bounded
 * on the one path capable of spending quickly.
 */
export function invalidateSpend(userId: string): void {
  for (const key of spendCache.keys()) {
    if (key.startsWith(`user:${userId}:`) || key.startsWith("global:")) spendCache.delete(key);
  }
}

export interface UserCost {
  userId: string;
  email: string;
  tier: string;
  totalUsd: number;
  byOperation: Record<string, number>;
  firstSeen: string | null;
  lastSeen: string | null;
}

/**
 * Spend per student over a window.
 *
 * Grouped in application code rather than SQL because the row count is small
 * (one per model call, not one per token) and a view would need migrating every
 * time an operation is added.
 */
export async function costsByUser(
  admin: SupabaseClient,
  options: { sinceDays?: number } = {}
): Promise<UserCost[]> {
  const since = new Date(
    Date.now() - (options.sinceDays ?? 30) * 86_400_000
  ).toISOString();

  const { data: rows } = await admin
    .from("usage_costs")
    .select("user_id, operation, cost_usd, occurred_at")
    .gte("occurred_at", since);

  if (!rows?.length) return [];

  const byUser = new Map<string, UserCost>();
  for (const r of rows) {
    const id = r.user_id as string;
    let u = byUser.get(id);
    if (!u) {
      u = {
        userId: id,
        email: "",
        tier: "",
        totalUsd: 0,
        byOperation: {},
        firstSeen: null,
        lastSeen: null,
      };
      byUser.set(id, u);
    }
    const cost = Number(r.cost_usd);
    u.totalUsd += cost;
    u.byOperation[r.operation as string] = (u.byOperation[r.operation as string] ?? 0) + cost;
    const at = r.occurred_at as string;
    if (!u.firstSeen || at < u.firstSeen) u.firstSeen = at;
    if (!u.lastSeen || at > u.lastSeen) u.lastSeen = at;
  }

  const { data: users } = await admin
    .from("users")
    .select("id, email, tier")
    .in("id", [...byUser.keys()]);

  for (const row of users ?? []) {
    const u = byUser.get(row.id as string);
    if (u) {
      u.email = row.email as string;
      u.tier = row.tier as string;
    }
  }

  return [...byUser.values()]
    .map((u) => ({ ...u, totalUsd: Number(u.totalUsd.toFixed(6)) }))
    .sort((a, b) => b.totalUsd - a.totalUsd);
}
