import "server-only";

/**
 * Rate limiting for the paths that spend money.
 *
 * Every embedding call and every model call has a real cost, and the credential
 * that reaches them (a device token, an MCP grant) lives on someone else's
 * machine. A leaked token with no throttle is an unbounded bill.
 *
 * In-memory and per-instance, deliberately. It is a spend ceiling, not a
 * fairness mechanism: serverless instances each keep their own counter, so the
 * true limit is the configured rate times the number of warm instances. That is
 * fine for stopping a runaway loop and useless against a distributed attacker,
 * which is the correct trade at this stage. Durable limits move to Postgres or
 * a KV store when there is a reason to care about the difference.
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

export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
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

/**
 * Limits by cost, not by uniformity.
 *
 * Retrieval embeds the query on every call, so it is metered tightly. Ingest
 * writes rows but calls no model. Indexing is the expensive one and is already
 * bounded per request, so this caps how fast that loop can spin.
 */
export const LIMITS = {
  /** Per MCP grant. A conversation makes a handful of tool calls, not hundreds. */
  mcp: { limit: 60, windowMs: 60_000 },
  /** Per device. Each call embeds a query. */
  search: { limit: 30, windowMs: 60_000 },
  /** Per device. Bounded work per call, so this caps the whole loop. */
  embed: { limit: 120, windowMs: 60_000 },
  /**
   * Per device, and the tightest of the indexing limits on purpose.
   *
   * This is the most expensive call in the product. Every request walks up to
   * two artifacts and spends one completion per batch of eight chunks, each
   * carrying a 9,000-character document prefix, so a single call costs
   * multiples of what an embedding pass does. It was also the one indexing
   * route with no limit at all, which made it the cheapest thing in the product
   * to abuse and the most expensive one to be wrong about.
   *
   * Lower than `embed` because the work per call is larger, not smaller: a
   * first pass over a real corpus is a few hundred artifacts, so 30 a minute
   * still drains a semester in well under an hour.
   */
  contextualize: { limit: 30, windowMs: 60_000 },
  /**
   * Per device. Signing an upload, receiving bytes, parsing, and chunking.
   *
   * Set against what a real sync actually does rather than against what feels
   * safe. The extension walks `needFiles` sequentially, one download and one
   * upload at a time, so a first sync of three hundred lecture PDFs is nowhere
   * near two a second even on a fast connection. Anything that is, is not a
   * sync.
   *
   * These routes spend storage, function time, and a PDF parse rather than
   * model tokens, which is why they sit above the inference limits and still
   * well below unbounded.
   */
  artifactWrite: { limit: 120, windowMs: 60_000 },
  /**
   * Per device. A maintenance sweep, not part of a sync.
   *
   * Each call re-reads up to five hundred artifacts and their leading chunks to
   * re-derive `kind`. It is idempotent and converges, so calling it repeatedly
   * buys nothing and costs a large read every time.
   */
  reclassify: { limit: 6, windowMs: 60_000 },
  /**
   * Per device. The panel's own chatter.
   *
   * `GET /api/devices/panel` runs five queries and the panel re-renders
   * whenever the page under it navigates; `PATCH /api/devices/me` writes the
   * schedule state on every alarm whose reason changed. Neither costs a model
   * call, and both are written by an extension a student can modify, so the
   * ceiling is about the database rather than the bill.
   */
  deviceState: { limit: 120, windowMs: 60_000 },
  /** Per device. A full sync is a few dozen course posts. */
  ingest: { limit: 60, windowMs: 60_000 },
  /** Per IP. Nothing legitimate needs to join a waitlist repeatedly. */
  waitlist: { limit: 5, windowMs: 60_000 },
  /** Per IP. Pairing codes have high entropy, but the lookup is still public. */
  devicePair: { limit: 30, windowMs: 60_000 },
  /** Per IP. Token exchange and refresh are public database lookups. */
  oauthToken: { limit: 60, windowMs: 60_000 },
} as const;
