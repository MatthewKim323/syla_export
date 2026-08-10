/**
 * The limiter, against a real database.
 *
 * Separate from the offline evals because the whole point of this change is
 * behaviour that only exists in Postgres: an in-memory counter passes any test
 * you can write about it and still fails the one thing asked of it, which is
 * holding when there is more than one of you.
 *
 * Two properties, and the second is the one that matters:
 *
 *   1. exactly `limit` calls are allowed, no more
 *   2. every call is counted, under concurrency, with no lost updates
 *
 * Property 2 is why `consume_rate_limit` is one `insert .. on conflict do
 * update .. returning` rather than a select followed by an update. The naive
 * version passes property 1 sequentially and quietly loses increments the
 * moment two requests overlap, which is precisely the traffic a limiter exists
 * for.
 *
 *   pnpm --filter web eval:rate-limit
 */
import { createAdminClient } from "../src/lib/supabase/admin";

const admin = createAdminClient();

let fail = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) fail++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

type Row = { allowed: boolean; remaining: number; retry_after_seconds: number };

async function consume(key: string, limit: number, windowMs: number): Promise<Row> {
  const { data, error } = await admin.rpc("consume_rate_limit", {
    p_key: key,
    p_limit: limit,
    p_window_ms: windowMs,
  });
  if (error) throw new Error(`consume_rate_limit: ${error.message}`);
  return (data as Row[])[0]!;
}

const keys: string[] = [];
const freshKey = (name: string) => {
  const key = `eval-${name}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  keys.push(key);
  return key;
};

try {
  console.log("\nDurable rate limiting");

  // --- sequential ----------------------------------------------------------
  {
    const key = freshKey("seq");
    const seen: Row[] = [];
    for (let i = 0; i < 5; i++) seen.push(await consume(key, 3, 60_000));

    check("the first three calls are allowed", seen.slice(0, 3).every((r) => r.allowed));
    check("the fourth is refused", seen[3]!.allowed === false);
    check(
      "remaining counts down and floors at zero",
      seen.map((r) => r.remaining).join(",") === "2,1,0,0,0",
      seen.map((r) => r.remaining).join(",")
    );
    // Zero would read to a client as "retry immediately", turning a refusal
    // into a spin against the thing that just refused it.
    check("a refusal carries a retry-after of at least a second", (seen[3]!.retry_after_seconds ?? 0) >= 1, `${seen[3]!.retry_after_seconds}s`);
    check(
      "and no more than the window",
      (seen[3]!.retry_after_seconds ?? 0) <= 60,
      `${seen[3]!.retry_after_seconds}s`
    );
  }

  // --- concurrent ----------------------------------------------------------
  // The property an in-memory Map cannot have.
  {
    const key = freshKey("race");
    const LIMIT = 10;
    const CALLS = 60;

    const rows = await Promise.all(
      Array.from({ length: CALLS }, () => consume(key, LIMIT, 60_000))
    );
    const allowed = rows.filter((r) => r.allowed).length;

    const { data: stored } = await admin
      .from("rate_limits")
      .select("count")
      .eq("bucket_key", key)
      .single();

    check(`exactly ${LIMIT} of ${CALLS} concurrent calls are allowed`, allowed === LIMIT, `${allowed}`);
    check(
      "every call was counted, so no increments were lost",
      stored?.count === CALLS,
      `stored ${stored?.count}, expected ${CALLS}`
    );
  }

  // --- isolation -----------------------------------------------------------
  // Buckets are per key. A limit reached by one student must not refuse another.
  {
    const a = freshKey("iso-a");
    const b = freshKey("iso-b");
    for (let i = 0; i < 3; i++) await consume(a, 3, 60_000);

    check("exhausting one bucket refuses it", (await consume(a, 3, 60_000)).allowed === false);
    check("and leaves a different bucket untouched", (await consume(b, 3, 60_000)).allowed === true);
  }

  // --- windows -------------------------------------------------------------
  // A short window proves the bucket actually rolls rather than counting
  // forever, without making the suite wait a minute to find out.
  {
    const key = freshKey("window");
    check("a one-second window allows its first call", (await consume(key, 1, 1_000)).allowed === true);
    check("and refuses the second inside the same window", (await consume(key, 1, 1_000)).allowed === false);

    await new Promise((r) => setTimeout(r, 1_200));
    check("but allows again once the window has rolled", (await consume(key, 1, 1_000)).allowed === true);
  }

  // --- input guard ---------------------------------------------------------
  {
    let threw = false;
    try {
      await consume(freshKey("bad"), 5, 0);
    } catch {
      threw = true;
    }
    check("a zero-length window is rejected rather than dividing by zero", threw);
  }
} finally {
  // Hermetic: every bucket this created goes, whatever happened above.
  for (const key of keys) {
    await admin.from("rate_limits").delete().eq("bucket_key", key);
  }
}

console.log(fail ? `\n${fail} check(s) failed\n` : "\nAll checks passed\n");
process.exit(fail ? 1 : 0);
