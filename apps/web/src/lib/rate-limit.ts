import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Rate limiting for the paths that spend money.
 *
 * Every embedding call and every model call has a real cost, and the credential
 * that reaches them (a device token, an MCP grant) lives on someone else's
 * machine. A leaked token with no throttle is an unbounded bill.
 *
 * **This used to be memory, and memory was the wrong place.** Counters lived in
 * a `Map` inside the serverless function, so each warm instance kept its own
 * and the real ceiling was the configured rate times however many were warm.
 * That multiplier grows with traffic, which means the limit loosened exactly as
 * load rose: the opposite of what a ceiling is for. The old comment called it a
 * spend ceiling and admitted it was "useless against a distributed attacker",
 * which was true and also understated it, because a single client retrying
 * through a load balancer is distributed enough.
 *
 * So the count now lives in Postgres, shared by every instance, incremented
 * atomically. See `0032_rate_limits.sql`.
 *
 * **Memory stays, in front, as a free reject.** One instance that has already
 * blown the limit on its own does not need to ask the database to confirm it,
 * and a runaway loop is precisely the case that lands on one instance. So the
 * in-memory bucket is a fast path for the obvious abuse and the durable counter
 * is the actual answer for everything else.
 */

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

/** Keeps the map from growing without bound on a long-lived instance. */
function sweep(now: number) {
  if (buckets.size < 5000) return;
  for (const [key, bucket] of buckets) if (bucket.resetAt < now) buckets.delete(key);
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/** The per-instance count. Advisory: it only ever knows about its own traffic. */
function localConsume(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  sweep(now);

  const existing = buckets.get(key);
  if (!existing || existing.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfterSeconds: 0 };
  }

  existing.count += 1;
  if (existing.count > limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  return { allowed: true, remaining: limit - existing.count, retryAfterSeconds: 0 };
}

interface LimitSpec {
  limit: number;
  windowMs: number;
  /**
   * Whether this limit is worth a database round trip.
   *
   * On for anything that spends money or writes rows, because those are the
   * limits that have to mean the same thing across every instance. Off for
   * chatter, where a shared counter would cost more than the call it guards.
   */
  durable: boolean;
}

/**
 * Limits by cost, not by uniformity.
 *
 * Retrieval embeds the query on every call, so it is metered tightly. Ingest
 * writes rows but calls no model. Indexing is the expensive one and is already
 * bounded per request, so this caps how fast that loop can spin.
 */
export const LIMITS = {
  /** Per student and connection. A conversation makes a handful of tool calls, not hundreds. */
  mcp: { limit: 60, windowMs: 60_000, durable: true },
  /** Per device. Each call embeds a query. */
  search: { limit: 30, windowMs: 60_000, durable: true },
  /** Per device. Bounded work per call, so this caps the whole loop. */
  embed: { limit: 120, windowMs: 60_000, durable: true },
  /**
   * Per device, and the tightest of the indexing limits on purpose.
   *
   * This is the most expensive call in the product. Every request walks up to
   * two artifacts and spends one completion per batch of eight chunks, each
   * carrying a 9,000-character document prefix, so a single call costs
   * multiples of what an embedding pass does. It was also the one indexing
   * route with no limit at all, which made it the cheapest thing in the product
   * to abuse and the most expensive one to be wrong about.
   */
  contextualize: { limit: 30, windowMs: 60_000, durable: true },
  /**
   * Per device. Signing an upload, receiving bytes, parsing, and chunking.
   *
   * Set against what a real sync actually does rather than against what feels
   * safe. The extension walks `needFiles` sequentially, one download and one
   * upload at a time, so a first sync of three hundred lecture PDFs is nowhere
   * near two a second even on a fast connection. Anything that is, is not a
   * sync.
   */
  artifactWrite: { limit: 120, windowMs: 60_000, durable: true },
  /**
   * Per device. A maintenance sweep, not part of a sync.
   *
   * Each call re-reads up to five hundred artifacts and their leading chunks to
   * re-derive `kind`. It is idempotent and converges, so calling it repeatedly
   * buys nothing and costs a large read every time.
   */
  reclassify: { limit: 6, windowMs: 60_000, durable: true },
  /**
   * Per device. The panel's own chatter, and the only limit that stays local.
   *
   * It guards database reads rather than spend, and it is the one limit called
   * often enough that a shared counter would cost more than the thing it is
   * protecting: a round trip to Postgres to decide whether to allow a round trip
   * to Postgres.
   */
  deviceState: { limit: 120, windowMs: 60_000, durable: false },
  /** Per device. A full sync is a few dozen course posts. */
  ingest: { limit: 60, windowMs: 60_000, durable: true },
  /** Per IP. Nothing legitimate needs to join a waitlist repeatedly. */
  waitlist: { limit: 5, windowMs: 60_000, durable: true },
  /** Per IP. Pairing codes have high entropy, but the lookup is still public. */
  devicePair: { limit: 30, windowMs: 60_000, durable: true },
  /** Per IP. Token exchange and refresh are public database lookups. */
  oauthToken: { limit: 60, windowMs: 60_000, durable: true },
  /**
   * Per IP. Open registration, because MCP clients cannot be pre-provisioned.
   *
   * Registering grants nothing on its own, so the cost of abuse is table growth
   * rather than access. Previously an inline pair of numbers inside the route,
   * which is how a limit ends up tuned in one place and forgotten in another.
   */
  oauthRegister: { limit: 20, windowMs: 60 * 60 * 1000, durable: true },
  /**
   * Per account. School autocomplete against the IPEDS snapshot.
   *
   * Database reads only, no paid inference, but it was the one session-authed
   * search with no bucket at all. Local rather than durable for the same
   * reason as deviceState: a Postgres round trip to ration Postgres round
   * trips protects nothing. A person types a school name once or twice;
   * sixty a minute is a script.
   */
  institutions: { limit: 60, windowMs: 60_000, durable: false },
  /** Per IP. Browser-sent CSP violation reports: informative, unauthenticated, bounded. */
  cspReport: { limit: 30, windowMs: 60_000, durable: false },
} as const satisfies Record<string, LimitSpec>;

export type LimitName = keyof typeof LIMITS;

/**
 * Count one request against a limit.
 *
 * `subject` is whatever the limit is per: a device id, a student, an IP. The
 * name is prefixed so two limits can never share a bucket by accident.
 *
 * **Fails open, deliberately.** If the durable counter is unreachable this
 * returns the local decision rather than refusing. Postgres being down does not
 * mean requests should be rejected by the limiter, it means they are about to
 * fail anyway for a better reason: every path this guards writes rows or reads
 * entitlement, so there is no scenario where the database is gone and spending
 * continues. Refusing here would only replace a clear error with a confusing
 * one, and the local bucket still holds the runaway-loop case.
 */
export async function consume(name: LimitName, subject: string): Promise<RateLimitResult> {
  const spec: LimitSpec = LIMITS[name];
  const key = `${name}:${subject}`;

  // Free, and enough on its own when one instance is looping.
  const local = localConsume(key, spec.limit, spec.windowMs);
  if (!local.allowed || !spec.durable) return local;

  try {
    const { data, error } = await createAdminClient().rpc("consume_rate_limit", {
      p_key: key,
      p_limit: spec.limit,
      p_window_ms: spec.windowMs,
    });
    if (error) throw new Error(error.message);

    const row = (data as RateLimitResult[] | null)?.[0] as
      | { allowed: boolean; remaining: number; retry_after_seconds: number }
      | undefined;
    if (!row) throw new Error("consume_rate_limit returned no row");

    return {
      allowed: row.allowed,
      remaining: row.remaining,
      retryAfterSeconds: row.retry_after_seconds,
    };
  } catch (e) {
    console.error("[rate-limit] durable counter unavailable, falling back to local", {
      name,
      detail: (e as Error).message,
    });
    return local;
  }
}
