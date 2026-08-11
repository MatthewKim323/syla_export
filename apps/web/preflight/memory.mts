/**
 * Learning memory, end to end, against the real database.
 *
 * The unit tests prove the summarisation is right given signals. This proves
 * the parts that only exist in production: that the entitlement gate actually
 * gates, that a real MCP search records a signal with a usable vector, that the
 * recall tool speaks in observations, and that forgetting really deletes.
 *
 * It writes to the live table under a throwaway marker and removes everything
 * it wrote, including on failure.
 */
import { createAdminClient } from "../src/lib/supabase/admin";
import { recordStudySignal, loadStudyProfile, forgetStudyHistory } from "../src/lib/study";
import { TOOLS } from "../src/lib/mcp/tools";
import { PASSAGE_FLOOR } from "../src/lib/retrieval";
import { preflightEmail } from "./account.mts";

let fail = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) fail++;
  console.log(`${ok ? "  ok  " : "  FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

const admin = createAdminClient();

const { data: user } = await admin
  .from("users")
  .select("id, tier, active_course_id")
  .eq("email", preflightEmail())
  .single();

if (!user) {
  console.error("no test user");
  process.exit(1);
}
const userId = user.id as string;
// search_course_materials follows the panel, so the course a signal is
// attributed to is whatever that search was actually scoped to.
const activeCourseId = (user.active_course_id as string | null) ?? null;

// Anything this script writes is identifiable and removable.
const MARK = "zzq-memory-probe";
// One clean query is unavoidable: appending a marker changes the query itself,
// and a search for "interaction term zzq-memory-probe" genuinely finds nothing,
// so it could never exercise the answered path. Tracked by exact text instead.
const CLEAN = "interaction term";
const cleanup = async () => {
  await admin.from("study_signals").delete().eq("user_id", userId).like("query", `%${MARK}%`);
  await admin.from("study_signals").delete().eq("user_id", userId).eq("query", CLEAN);
};
await cleanup();

const before = await admin
  .from("study_signals")
  .select("id", { count: "exact", head: true })
  .eq("user_id", userId);
const preExisting = before.count ?? 0;

try {
  // --- 1. the entitlement gate is a write gate, not a read gate -------------
  await recordStudySignal({
    userId,
    tier: "free",
    query: `free tier ${MARK}`,
    tool: "probe",
    resultCount: 3,
    topScore: 0.6,
  });
  const { count: afterFree } = await admin
    .from("study_signals")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .like("query", `%${MARK}%`);
  check("a free-tier student has nothing recorded at all", afterFree === 0, `${afterFree} rows`);

  // --- 2. a paid student is recorded ---------------------------------------
  await recordStudySignal({
    userId,
    tier: "pro",
    query: `paid tier ${MARK}`,
    tool: "probe",
    resultCount: 3,
    topScore: 0.6,
  });
  const { count: afterPro } = await admin
    .from("study_signals")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .like("query", `%${MARK}%`);
  check("a paid student is recorded", afterPro === 1, `${afterPro} rows`);

  // --- 3. a real search records a real vector ------------------------------
  const search = TOOLS.find((t) => t.name === "search_course_materials")!;
  const result = (await search.handler(
    // Genuinely off-topic, so it should fall under the relevance floor and
    // record as unanswered. Picked over a nonsense string because a rare token
    // still rides along with whatever the rest of the query matches: on the
    // real corpus "regression assumptions <marker>" returned three good hits.
    { query: `how to bake sourdough bread ${MARK}`, limit: 3 },
    { userId, tier: "pro" }
  )) as { passages: unknown[] };
  check("the search itself still works", Array.isArray(result.passages));

  // Recording is fire-and-forget by design, so this waits rather than assuming.
  await new Promise((r) => setTimeout(r, 2500));

  const { data: recorded } = await admin
    .from("study_signals")
    .select("query, embedding, tool, result_count, top_score, course_id")
    .eq("user_id", userId)
    .like("query", `%${MARK}%`)
    .eq("tool", "search_course_materials")
    .maybeSingle();

  check("a real search leaves a signal", !!recorded, recorded ? "" : "none written");
  if (recorded) {
    const vec = typeof recorded.embedding === "string" ? JSON.parse(recorded.embedding) : recorded.embedding;
    check(
      "carrying the vector the search already paid for",
      Array.isArray(vec) && vec.length === 1536,
      `${Array.isArray(vec) ? vec.length : typeof vec} dims`
    );
    // Not "returns nothing": retrieval deliberately never trims to zero, so an
    // off-topic question still comes back with its single least-bad passage at
    // a visibly poor score. What makes it a gap is that score, which is the
    // same number the summariser judges on.
    check(
      "an off-topic question records as unanswered",
      recorded.top_score !== null && recorded.top_score < PASSAGE_FLOOR,
      `top ${recorded.top_score}, floor ${PASSAGE_FLOOR}`
    );
  }

  // --- 3b. and a question the corpus can answer records the score ----------
  await search.handler({ query: CLEAN, limit: 3 }, { userId, tier: "pro" });
  await new Promise((r) => setTimeout(r, 2500));
  const { data: good } = await admin
    .from("study_signals")
    .select("result_count, top_score, course_id")
    .eq("user_id", userId)
    .eq("query", CLEAN)
    .order("occurred_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  check(
    "an answerable question records what the corpus returned",
    !!good && good.result_count > 0 && typeof good.top_score === "number",
    good ? `${good.result_count} results, top ${good.top_score}` : "none written"
  );
  check(
    "the signal is attributed to the course the search was scoped to",
    !!good && good.course_id === activeCourseId,
    good ? `${good.course_id} vs ${activeCourseId}` : ""
  );

  // --- 4. recall speaks in observations ------------------------------------
  const recall = TOOLS.find((t) => t.name === "recall_study_context")!;
  check("the recall tool is registered", !!recall);
  const context = (await recall.handler({}, { userId, tier: "pro" })) as {
    summary: string | null;
    focuses: { observation: string }[];
    gaps: unknown[];
  };
  check("recall returns without error", context !== null && typeof context === "object");

  const emitted = JSON.stringify(context).toLowerCase();
  const VERDICTS = ["struggl", "weak at", "doesn't understand", "does not understand", "bad at", "mastery", "proficien"];
  const leaked = VERDICTS.filter((w) => emitted.includes(w));
  check("nothing it emits judges the student", leaked.length === 0, leaked.join(", "));

  // --- 5. forgetting is a real delete --------------------------------------
  // Only run when this account has no real history to lose. Forgetting is by
  // definition unscoped, so on an account with genuine signals this check would
  // destroy the very data it is meant to protect, and a test that damages a
  // student to prove they are safe has failed at the thing it is testing.
  if (preExisting === 0) {
    await forgetStudyHistory(userId);
    const { count: afterForget } = await admin
      .from("study_signals")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId);
    check("forgetting removes every row", afterForget === 0, `${afterForget} left`);

    const profile = await loadStudyProfile(userId, "pro");
    check("and the profile reads back empty", profile.totalQuestions === 0 && profile.headline === null);
  } else {
    console.log(`  skip  forget check: account holds ${preExisting} real signal(s), refusing to delete them`);
  }
} finally {
  await cleanup();
}

console.log(fail ? `\n  ${fail} failed` : "\n  all passed");
process.exit(fail ? 1 : 0);
