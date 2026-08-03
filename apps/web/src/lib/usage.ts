import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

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

export type Operation = "embed" | "contextualize" | "rerank";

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
