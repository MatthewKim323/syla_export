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

/** Charge the account, then drop the cached sum so the next read is honest. */
async function spend(usd: number) {
  await admin.from("usage_costs").insert({
    user_id: userId,
    operation: "embed",
    model: "text-embedding-3-large",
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

  const freeCap = limitsFor("free").monthlySpendCapUsd;
  const proCap = limitsFor("pro").monthlySpendCapUsd;

  // --- a new account may spend ---------------------------------------------
  {
    const d = await checkSpend(admin, userId, "free");
    check("a fresh account is allowed", d.allowed === true);
    check("and is told what its ceiling is", d.capUsd === freeCap, `${d.capUsd}`);
  }

  // --- under the cap --------------------------------------------------------
  {
    await spend(freeCap / 2);
    const d = await checkSpend(admin, userId, "free");
    check("halfway to the cap is still allowed", d.allowed === true, `$${d.spentUsd?.toFixed(2)}`);
  }

  // --- at the cap -----------------------------------------------------------
  // The interesting boundary. Reaching the cap must refuse, not merely exceeding
  // it, or the last request through is always one that should not have been.
  {
    await spend(freeCap / 2);
    const d = await checkSpend(admin, userId, "free");
    check("reaching the cap refuses", d.allowed === false, `$${d.spentUsd?.toFixed(2)}`);
    check("and names which ceiling stopped it", d.reason === "account_cap", String(d.reason));
  }

  // --- the tier is what decides --------------------------------------------
  // Same spend, same account, different entitlement. This is what makes an
  // upgrade take effect immediately rather than at the next billing period.
  {
    const d = await checkSpend(admin, userId, "pro");
    check(
      "the same spend is fine on a tier with a higher ceiling",
      d.allowed === true && d.capUsd === proCap,
      `cap $${d.capUsd}`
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
