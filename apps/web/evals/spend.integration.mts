/**
 * The ceilings, against a real database.
 *
 * `usage_costs` recorded every paid call from the day it was added, and nothing
 * ever read it to refuse one. The numbers were right and the bill was still
 * unbounded, which is the failure mode this file exists to make impossible to
 * reintroduce: a measurement wearing a control's clothes passes every test
 * about its own accuracy.
 *
 * So each check here spends fake money and then asserts that Syla says no.
 *
 * Hermetic. It creates its own account, writes its own usage rows, and deletes
 * all of it in a `finally`.
 *
 *   pnpm --filter web eval:spend
 */
import { randomBytes } from "node:crypto";
import { limitsFor } from "@syla/core";
import { createAdminClient } from "../src/lib/supabase/admin";
import { checkSpend, invalidateSpend } from "../src/lib/usage";
import { embedBatch } from "../src/lib/embed";
import { contextualizeBatch } from "../src/lib/contextualize";
import { rerank } from "../src/lib/rerank";

const admin = createAdminClient();

let fail = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) fail++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

const email = `spend-${randomBytes(4).toString("hex")}@example.invalid`;
let userId: string | null = null;

/**
 * Charge the account against one of the two budgets.
 *
 * `embed` and `contextualize` build the index; `rerank` answers a question.
 * Which one a cost lands in is the entire subject of this file: they used to
 * share a ceiling, which meant the number large enough to index a whole term
 * also permitted that much querying every month forever, and Pro ran at a 12%
 * gross margin as a result.
 */
async function spend(usd: number, kind: "indexing" | "query" = "indexing") {
  await admin.from("usage_costs").insert({
    user_id: userId,
    operation: kind === "indexing" ? "embed" : "rerank",
    model: kind === "indexing" ? "text-embedding-3-large" : "gpt-4.1-nano",
    input_tokens: 0,
    output_tokens: 0,
    cost_usd: usd,
  });
  invalidateSpend(userId!);
}

try {
  console.log("\nSpend ceilings");

  await admin.from("allowed_emails").insert({ email, note: "spend eval" });
  const { data: created, error } = await admin
    .from("users")
    .insert({ email, tier: "free" })
    .select("id")
    .single();
  if (error || !created) throw new Error(`could not create test account: ${error?.message}`);
  userId = created.id as string;

  const freeQueryCap = limitsFor("free").monthlyQueryCapUsd;
  const proQueryCap = limitsFor("pro").monthlyQueryCapUsd;
  const freeIndexCap =
    limitsFor("free").indexingCapUsdPerCourse * limitsFor("free").activeCourses;

  // --- a new account may spend ---------------------------------------------
  {
    const q = await checkSpend(admin, userId, "free", "query");
    check("a fresh account may ask questions", q.allowed === true);
    check("and is told its query ceiling", q.capUsd === freeQueryCap, `${q.capUsd}`);

    const i = await checkSpend(admin, userId, "free", "indexing");
    check("and may index", i.allowed === true);
    check("against a different ceiling", i.capUsd === freeIndexCap, `${i.capUsd}`);
  }

  // --- the two budgets do not touch each other -----------------------------
  /*
   * The property the whole split exists for.
   *
   * Indexing a whole term must not consume the allowance for answering
   * questions, and a heavy month of questions must not stop somebody adding a
   * course. Sharing one number is what forced the Pro ceiling to within pennies
   * of the price.
   */
  {
    await spend(freeIndexCap, "indexing");

    const i = await checkSpend(admin, userId, "free", "indexing");
    check("filling the indexing budget refuses indexing", i.allowed === false, `$${i.spentUsd?.toFixed(3)}`);
    check("and names which ceiling stopped it", i.reason === "account_cap", String(i.reason));

    const q = await checkSpend(admin, userId, "free", "query");
    check(
      "but questions are unaffected, because indexing is not querying",
      q.allowed === true,
      `query spend $${q.spentUsd?.toFixed(3)}`
    );
  }

  // --- and the other way round ---------------------------------------------
  {
    await spend(freeQueryCap, "query");

    const q = await checkSpend(admin, userId, "free", "query");
    check("filling the query budget refuses questions", q.allowed === false, `$${q.spentUsd?.toFixed(3)}`);

    const pro = await checkSpend(admin, userId, "pro", "query");
    check(
      "the same spend is fine on a tier with a higher ceiling",
      pro.allowed === true && pro.capUsd === proQueryCap,
      `cap $${pro.capUsd}`
    );
  }

  // --- the kill switch outranks everything ---------------------------------
  {
    process.env.SYLA_DISABLE_PAID_INFERENCE = "1";
    try {
      const d = await checkSpend(admin, userId, "pro");
      check("the kill switch refuses an account nowhere near its cap", d.allowed === false);
      check("and says so plainly", d.reason === "disabled", String(d.reason));

      // Each provider is checked at its own boundary, so a route that forgets
      // to ask still cannot spend.
      let threw = false;
      try {
        await embedBatch(["anything"]);
      } catch {
        threw = true;
      }
      check("embedding throws, which degrades search to keyword-only", threw);

      const ctx = await contextualizeBatch("Doc", "ECON 101", "body", [
        { id: "c1", text: "chunk", page: 1 },
      ]);
      check(
        "contextualising fails soft and spends nothing",
        ctx.costUsd === 0 && ctx.contexts.size === 0,
        ctx.error ?? ""
      );

      const candidates = [
        { chunkId: "a", score: 1 },
        { chunkId: "b", score: 0.9 },
      ] as unknown as Parameters<typeof rerank>[1];
      const rr = await rerank("a question", candidates, 8);
      check(
        "reranking fails soft and leaves the order untouched",
        rr.applied === false && rr.costUsd === 0 && rr.candidates.length === 2
      );
    } finally {
      delete process.env.SYLA_DISABLE_PAID_INFERENCE;
    }
  }

  // --- and it is genuinely off again ---------------------------------------
  {
    invalidateSpend(userId);
    const d = await checkSpend(admin, userId, "pro");
    check("clearing the switch restores normal service", d.allowed === true);
  }
} finally {
  if (userId) {
    await admin.from("usage_costs").delete().eq("user_id", userId);
    await admin.from("users").delete().eq("id", userId);
  }
  await admin.from("allowed_emails").delete().eq("email", email);
}

console.log(fail ? `\n${fail} check(s) failed\n` : "\nAll checks passed\n");
process.exit(fail ? 1 : 0);
