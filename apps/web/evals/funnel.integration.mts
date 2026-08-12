/**
 * A creator's link, all the way to an account.
 *
 * The offline eval covers the rules. This covers the one thing they cannot: the
 * seam where an anonymous visitor becomes a person. Everything before signup
 * belongs to a cookie and everything after belongs to a user, and if those are
 * not joined then the only measurable conversion is signup-to-paid while the
 * expensive drop-off happens earlier.
 *
 * There is no unit-testable version of "these two rows are the same human".
 *
 * Hermetic: its own visitor id, its own account, deleted in a `finally`.
 *
 *   pnpm --filter web eval:funnel-db
 */
import { randomBytes } from "node:crypto";
import { attributionFrom } from "@syla/core";
import { createAdminClient } from "../src/lib/supabase/admin";
import {
  attributeAccount,
  claimVisitor,
  decodeAttribution,
  encodeAttribution,
  recordStep,
} from "../src/lib/funnel";

const admin = createAdminClient();

let failures = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

const tag = randomBytes(4).toString("hex");
const visitorId = `eval-visitor-${tag}`;
const email = `funnel-${tag}@example.invalid`;
let userId: string | null = null;

const rows = async () => {
  const { data } = await admin
    .from("funnel_events")
    .select("event, ref, user_id")
    .eq("visitor_id", visitorId);
  return data ?? [];
};

try {
  console.log("\nFunnel, end to end");

  // --- a creator link ------------------------------------------------------
  const attribution = attributionFrom(
    new URLSearchParams(`ref=eval_${tag}&utm_source=tiktok`),
    "/"
  );
  check("the link parses as attribution", attribution?.ref === `eval_${tag}`);

  /*
   * The cookie round trip, which shipped broken.
   *
   * The first version wrote `encodeURIComponent(JSON.stringify(...))` and read
   * it back with one `decodeURIComponent`. `NextResponse.cookies.set` encodes
   * the value itself, so what reached the browser was encoded twice, one decode
   * left `%7B%22ref%22...`, and `JSON.parse` threw into a catch that returns
   * null. Attribution was captured perfectly and discarded on every read: every
   * visitor would have reported as "(direct)" forever.
   *
   * It was found by reading a real Set-Cookie header off production, not by a
   * test, because there was no test that went through the encoding rather than
   * around it. This is that test.
   */
  const roundTripped = decodeAttribution(encodeAttribution(attribution!));
  check("attribution survives the cookie encoding", roundTripped?.ref === attribution!.ref);
  check("including the utm fields", roundTripped?.utmSource === "tiktok");
  check(
    "and the encoded form needs no escaping, so nothing can double-encode it",
    /^[A-Za-z0-9_-]+$/.test(encodeAttribution(attribution!))
  );
  check("a hand-edited cookie decodes to null rather than throwing", decodeAttribution("not-base64!!") === null);
  check("and so does a cookie holding a bare array", decodeAttribution(Buffer.from("[1,2]").toString("base64url")) === null);

  // --- anonymous, before any account exists --------------------------------
  const first = await recordStep("landing_view", { visitorId, attribution });
  check("the landing view is recorded", first === true);

  const duplicate = await recordStep("landing_view", { visitorId, attribution });
  /*
   * A page that re-renders is not a second visitor.
   *
   * This is the denominator every conversion rate divides by and the number a
   * payment decision is made against, so inflating it is not a cosmetic
   * problem: it makes every creator look worse than they are and makes the
   * cheapest one look cheapest for the wrong reason.
   */
  check("a second view of the same page is not a second visitor", duplicate === false);
  check("and only one row exists", (await rows()).filter((r) => r.event === "landing_view").length === 1);

  await recordStep("signup_started", { visitorId, attribution });
  const before = await rows();
  check("pre-signup events carry the creator", before.every((r) => r.ref === `eval_${tag}`));
  check("and belong to no account yet", before.every((r) => r.user_id === null));

  // --- the account appears -------------------------------------------------
  await admin.from("allowed_emails").insert({ email, note: "funnel eval" });
  const { data: created, error } = await admin
    .from("users")
    .insert({ email, tier: "free" })
    .select("id")
    .single();
  if (error || !created) throw new Error(`could not create account: ${error?.message}`);
  userId = created.id as string;

  await claimVisitor(visitorId, userId);
  await attributeAccount(userId, attribution);

  const after = await rows();
  check(
    "signing up claims the visitor's whole history",
    after.length > 0 && after.every((r) => r.user_id === userId),
    `${after.filter((r) => r.user_id === userId).length}/${after.length}`
  );

  const { data: account } = await admin
    .from("users")
    .select("attribution, attributed_at")
    .eq("id", userId)
    .single();
  check(
    "and pins the creator to the account, so it outlives the cookie",
    (account?.attribution as { ref?: string })?.ref === `eval_${tag}`
  );
  check("with a timestamp", Boolean(account?.attributed_at));

  // --- first touch wins ----------------------------------------------------
  /*
   * The rule that decides who gets paid.
   *
   * Somebody discovers Syla through a creator, wanders off, and comes back via
   * a retargeting ad before subscribing. Last touch would hand the revenue to
   * the ad and tell you the creator produced nothing, which is exactly backwards
   * and would end their contract.
   */
  await attributeAccount(userId, { ref: "some_retargeting_ad" });
  const { data: unchanged } = await admin
    .from("users")
    .select("attribution")
    .eq("id", userId)
    .single();
  check(
    "a later touch never overwrites the first",
    (unchanged?.attribution as { ref?: string })?.ref === `eval_${tag}`,
    String((unchanged?.attribution as { ref?: string })?.ref)
  );

  // --- activation ----------------------------------------------------------
  /*
   * Recorded exactly as production records it: an account and nothing else.
   *
   * This matters more than it looks. The MCP server has no cookie, so it passes
   * only a user id and `recordStep` files the row under a synthetic
   * `user:<id>` visitor. Passing `visitorId` here too would make the test agree
   * with itself and prove nothing: the first version of the rollup joined on
   * visitor and reported zero activations for every creator, and a test written
   * the convenient way would have gone green anyway.
   */
  const activated = await recordStep("activated", { userId });
  check("the first successful answer is activation", activated === true);
  const again = await recordStep("activated", { userId });
  check("and a second one is not activation twice", again === false);

  // --- the rollup ----------------------------------------------------------
  const { data: creator } = await admin
    .from("creator_funnel")
    .select("*")
    .eq("ref", `eval_${tag}`)
    .maybeSingle();
  check("the creator appears in the rollup", Boolean(creator), JSON.stringify(creator ?? {}));
  check("with one visitor", (creator as { visitors?: number } | null)?.visitors === 1);
  check("counted as activated", (creator as { activated?: number } | null)?.activated === 1);
  check(
    "and not yet as subscribed",
    (creator as { subscribed?: number } | null)?.subscribed === 0
  );
} finally {
  await admin.from("funnel_events").delete().eq("visitor_id", visitorId);
  if (userId) {
    // Both shapes: the rows claimed onto the account, and the ones the MCP
    // server files under a synthetic `user:<id>` visitor with no cookie.
    await admin.from("funnel_events").delete().eq("user_id", userId);
    await admin.from("funnel_events").delete().eq("visitor_id", `user:${userId}`);
    await admin.from("users").delete().eq("id", userId);
  }
  await admin.from("allowed_emails").delete().eq("email", email);
}

console.log(failures ? `\n${failures} check(s) failed\n` : "\nAll checks passed\n");
process.exit(failures ? 1 : 0);
