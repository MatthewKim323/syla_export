/**
 * Retrieval capture, end to end.
 *
 * The value of this feature is entirely in what it records being faithful: a
 * captured trace is used later to decide whether a pipeline change helped, so a
 * trace that quietly drops the ranking, or records a ranking that was never
 * returned, produces confident conclusions from nothing.
 *
 * Also checks the part that is easy to forget: the erase control has to reach
 * this table too. A forget button that clears one of two tables holding the
 * same questions is worse than not offering one.
 */
import { createAdminClient } from "../src/lib/supabase/admin";
import { recordRetrieval, forgetTraces, unjudgedTraces } from "../src/lib/capture";
import { TOOLS } from "../src/lib/mcp/tools";
import { preflightEmail } from "./account.mts";

let fail = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) fail++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

const admin = createAdminClient();
const { data: user } = await admin
  .from("users")
  .select("id")
  .eq("email", preflightEmail())
  .single();
if (!user) {
  console.error("no test user");
  process.exit(1);
}
const userId = user.id as string;

const MARK = "zzq-capture-probe";
const cleanup = async () => {
  await admin.from("retrieval_traces").delete().eq("user_id", userId).like("query", `%${MARK}%`);
};
await cleanup();

try {
  // --- 1. a real search through the real tool leaves a faithful trace -------
  const search = TOOLS.find((t) => t.name === "search_course_materials")!;
  const query = `interaction term ${MARK}`;
  const result = (await search.handler({ query, limit: 3 }, { userId, tier: "pro" })) as {
    passages: { citation: { artifactId: string; artifact: string } }[];
  };

  await new Promise((r) => setTimeout(r, 2500));

  const { data: trace } = await admin
    .from("retrieval_traces")
    .select("query, results, stats, top_cosine, latency_ms, intent, verdict")
    .eq("user_id", userId)
    .eq("query", query)
    .maybeSingle();

  check("a search leaves a trace", !!trace, trace ? "" : "none written");

  if (trace) {
    const stored = (trace.results ?? []) as { artifactId: string; rank: number }[];
    check(
      "the trace records exactly what was returned",
      stored.length === result.passages.length,
      `${stored.length} stored vs ${result.passages.length} returned`
    );
    check(
      "in the order it was returned",
      stored.every((r, i) => r.rank === i && r.artifactId === result.passages[i]?.citation.artifactId)
    );
    // The whole reason to store artifact and page rather than chunk id: a
    // re-chunk changes every chunk id and would invalidate every trace, while
    // artifact and page is also the grain the eval judges at.
    check("keyed by artifact, not chunk", stored.every((r) => !!r.artifactId));
    check("no passage text is copied", !JSON.stringify(trace.results).includes("regression is"));
    check("stage counters are kept", typeof (trace.stats as Record<string, unknown>)?.keywordHits === "number");
    check("latency is recorded", typeof trace.latency_ms === "number", `${trace.latency_ms}ms`);
    check("it starts unjudged", trace.verdict === null);
  }

  // --- 2. the review queue puts the weakest first --------------------------
  await recordRetrieval({
    userId,
    query: `a strong one ${MARK}`,
    courseIds: null,
    passages: [],
    debug: {
      intent: { intent: "material" } as never,
      keywordHits: 1, vectorHits: 1, fusedHits: 1,
      vectorEnabled: true, rerankApplied: true, latencyMs: 10,
      topCosine: 0.9, stageErrors: {},
    stageMs: {},
    },
  });
  await recordRetrieval({
    userId,
    query: `a weak one ${MARK}`,
    courseIds: null,
    passages: [],
    debug: {
      intent: { intent: "material" } as never,
      keywordHits: 0, vectorHits: 0, fusedHits: 0,
      vectorEnabled: true, rerankApplied: false, latencyMs: 10,
      topCosine: 0.12, stageErrors: {},
    stageMs: {},
    },
  });

  const queue = await unjudgedTraces(50);
  const weakAt = queue.findIndex((t) => t.query === `a weak one ${MARK}`);
  const strongAt = queue.findIndex((t) => t.query === `a strong one ${MARK}`);
  check(
    "the review queue surfaces weak queries before confident ones",
    weakAt >= 0 && strongAt >= 0 && weakAt < strongAt,
    `weak at ${weakAt}, strong at ${strongAt}`
  );

  // --- 3. an over-long paste is not an eval case ---------------------------
  const paste = `${MARK} ${"lorem ipsum ".repeat(60)}`;
  await recordRetrieval({
    userId,
    query: paste,
    courseIds: null,
    passages: [],
    debug: {
      intent: { intent: "material" } as never,
      keywordHits: 0, vectorHits: 0, fusedHits: 0,
      vectorEnabled: true, rerankApplied: false, latencyMs: 10,
      stageErrors: {},
    stageMs: {},
    },
  });
  const { count: pasted } = await admin
    .from("retrieval_traces")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("query", paste);
  check("a pasted wall of text is not captured", pasted === 0, `${pasted} rows`);

  // --- 4. forgetting reaches this table too --------------------------------
  await forgetTraces(userId);
  const { count: left } = await admin
    .from("retrieval_traces")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);
  check("the erase control clears captured queries", left === 0, `${left} left`);
} finally {
  await cleanup();
}

console.log(fail ? `\n  ${fail} failed` : "\n  all passed");
process.exit(fail ? 1 : 0);
