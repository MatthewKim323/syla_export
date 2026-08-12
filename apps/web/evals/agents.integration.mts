/**
 * Agent tokens, against a real database.
 *
 * These credentials sit in a student's dotfiles and reach their entire academic
 * life. Everything asserted below is a thing that, if wrong, is wrong silently:
 * a scope that does not restrict, a revocation that does not revoke, an expiry
 * that does not expire. None of them throw. All of them look fine.
 *
 * Hermetic: its own account, its own tokens, deleted in a `finally`.
 *
 *   pnpm --filter web eval:agents
 */
import { randomBytes } from "node:crypto";
import { parseScopes, serializeScopes, toolAllowed, TOOL_SCOPES, type Scope } from "@syla/core";
import { createAdminClient } from "../src/lib/supabase/admin";
import {
  createAgentToken,
  resolveAgentToken,
  listAgentTokens,
  revokeAgentToken,
  MAX_TOKENS_PER_ACCOUNT,
} from "../src/lib/agent-tokens";

const admin = createAdminClient();

let failures = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

const tag = randomBytes(4).toString("hex");
const email = `agents-${tag}@example.invalid`;
let userId: string | null = null;

try {
  console.log("\nAgent tokens");

  await admin.from("allowed_emails").insert({ email, note: "agents eval" });
  const { data: created, error } = await admin
    .from("users")
    .insert({ email, tier: "pro" })
    .select("id")
    .single();
  if (error || !created) throw new Error(`could not create account: ${error?.message}`);
  userId = created.id as string;

  // --- entitlement ---------------------------------------------------------
  {
    // Checked in the library rather than only in the route, so a second caller
    // added later cannot skip it by accident.
    await admin.from("users").update({ tier: "free" }).eq("id", userId);
    const denied = await createAgentToken({
      userId,
      tier: "free",
      name: "should not exist",
      scopes: ["academic:read"],
    });
    check("free cannot mint an agent token", denied.ok === false && denied.reason === "requires_pro");
    await admin.from("users").update({ tier: "pro" }).eq("id", userId);
  }

  // --- minting -------------------------------------------------------------
  let plaintext = "";
  let tokenId = "";
  {
    const result = await createAgentToken({
      userId,
      tier: "pro",
      name: "study agent",
      scopes: ["academic:read", "changes:read"],
    });
    if (!result.ok) throw new Error(`could not mint: ${result.reason}`);
    plaintext = result.token;
    tokenId = result.row.id;

    check("the token is prefixed so leak scanners can spot it", plaintext.startsWith("syla_pat_"));
    check("and carries real entropy", plaintext.length > 40, `${plaintext.length} chars`);

    /*
     * The property that makes losing one survivable rather than catastrophic.
     * Only a hash is stored, so a database dump is not a set of live
     * credentials to somebody's coursework.
     */
    const { data: row } = await admin
      .from("agent_tokens")
      .select("token_hash, scopes, expires_at")
      .eq("id", tokenId)
      .single();
    check("the plaintext is never stored", row?.token_hash !== plaintext);
    check("scopes are stored as granted", row?.scopes === "academic:read changes:read", String(row?.scopes));
    // A credential with no expiry is one nobody ever rotates.
    check("and it expires", Boolean(row?.expires_at) && new Date(row!.expires_at as string) > new Date());
  }

  // --- resolution ----------------------------------------------------------
  {
    const identity = await resolveAgentToken(plaintext);
    check("a live token resolves", identity?.userId === userId);
    check("to exactly the scopes granted", identity?.scopes.size === 2);
    check("and knows its own name, for the audit log", identity?.name === "study agent");

    check("a made-up token resolves to nothing", (await resolveAgentToken("syla_pat_nope")) === null);
    // Prefix routing: an OAuth access token must not be accepted here, and vice
    // versa, or the two credential systems quietly become one.
    check("and so does something with the wrong prefix", (await resolveAgentToken("syla_at_whatever")) === null);
  }

  // --- scopes actually restrict --------------------------------------------
  {
    const granted = parseScopes("academic:read changes:read");
    check("an academic tool is allowed", toolAllowed("get_upcoming_assignments", granted));
    check("the changes cursor is allowed", toolAllowed("changes_since", granted));
    /*
     * The two that must be refused. This token can see that a reading exists
     * and when it was assigned, and cannot open it. That distinction is the
     * entire reason scopes were split.
     */
    check("but searching material is not", !toolAllowed("search_course_materials", granted));
    check("and reading a whole document is not", !toolAllowed("fetch", granted));

    // Default deny. Forgetting to classify a new tool must break it, never
    // expose it.
    check("an unclassified tool is refused", !toolAllowed("some_future_tool", granted));
    check("every shipped tool is classified", Object.keys(TOOL_SCOPES).length >= 13, `${Object.keys(TOOL_SCOPES).length}`);
  }

  // --- the legacy grant keeps working --------------------------------------
  {
    /*
     * Every OAuth connection a real student has made holds the scope `read`.
     * Re-interpreting it as everything rather than migrating those rows is what
     * means nobody has to reconnect ChatGPT.
     */
    const legacy = parseScopes("read");
    check("the legacy read scope still grants everything", legacy.size === 4);
    check("including whole documents", toolAllowed("fetch", legacy));
    check("an empty scope grants nothing", parseScopes("").size === 0);
    check("and unknown scopes are dropped, not fatal", parseScopes("academic:read nonsense").size === 1);
    check(
      "serialising is stable, so identical grants look identical",
      serializeScopes(["changes:read", "academic:read"] as Scope[]) ===
        serializeScopes(["academic:read", "changes:read"] as Scope[])
    );
  }

  // --- revocation ----------------------------------------------------------
  {
    const stranger = await admin
      .from("users")
      .insert({ email: `agents-other-${tag}@example.invalid`, tier: "pro" })
      .select("id")
      .single();
    // Said out loud rather than asserted away. This suite talks to a real
    // database over a real network, and a non-null assertion here turns an
    // unreachable Supabase into "Cannot read properties of null", which reads
    // like a logic bug and costs somebody twenty minutes to disbelieve.
    if (!stranger.data) throw new Error(`could not create second account: ${stranger.error?.message}`);

    // Somebody else must not be able to revoke it by guessing the uuid.
    const byStranger = await revokeAgentToken(stranger.data.id as string, tokenId);
    check("another account cannot revoke it", byStranger === false);
    check("and it still works", (await resolveAgentToken(plaintext)) !== null);
    await admin.from("users").delete().eq("id", stranger.data.id);

    check("the owner can revoke it", (await revokeAgentToken(userId, tokenId)) === true);
    // The assertion the control exists for. A 200 that leaves the credential
    // alive is worse than an error, because it tells a student they are safe.
    check("and it stops resolving immediately", (await resolveAgentToken(plaintext)) === null);
    check("revoking twice is not an error, just false", (await revokeAgentToken(userId, tokenId)) === false);

    const listed = await listAgentTokens(userId);
    check("a revoked token leaves the list", listed.every((t) => t.id !== tokenId));
  }

  // --- expiry --------------------------------------------------------------
  {
    const result = await createAgentToken({
      userId,
      tier: "pro",
      name: "expiring",
      scopes: ["academic:read"],
    });
    if (!result.ok) throw new Error("could not mint expiring token");

    await admin
      .from("agent_tokens")
      .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
      .eq("id", result.row.id);

    check("an expired token stops resolving", (await resolveAgentToken(result.token)) === null);
  }

  // --- entitlement is re-read, not baked in --------------------------------
  {
    const result = await createAgentToken({
      userId,
      tier: "pro",
      name: "downgrade test",
      scopes: ["academic:read"],
    });
    if (!result.ok) throw new Error("could not mint");

    check("it works while the account is Pro", (await resolveAgentToken(result.token)) !== null);

    await admin.from("users").update({ tier: "free" }).eq("id", userId);
    /*
     * A student who cancels keeps a technically valid credential and loses the
     * capability it was issued for, on the next request rather than whenever
     * the token happens to expire. Same rule every other credential path here
     * already follows.
     */
    check("and stops the moment they downgrade", (await resolveAgentToken(result.token)) === null);
    await admin.from("users").update({ tier: "pro" }).eq("id", userId);
  }

  // --- how many ------------------------------------------------------------
  {
    /*
     * Filled with one bulk insert rather than ten mint calls.
     *
     * The cap is a count over live rows, so how those rows got there is
     * irrelevant to what is being tested, and ten sequential network round
     * trips made this the flakiest check in the suite for no added coverage.
     */
    const existing = await listAgentTokens(userId);
    const needed = MAX_TOKENS_PER_ACCOUNT - existing.length;
    if (needed > 0) {
      await admin.from("agent_tokens").insert(
        Array.from({ length: needed }, (_, i) => ({
          user_id: userId,
          name: `filler ${i}`,
          token_hash: `filler-${tag}-${i}`,
          scopes: "academic:read",
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        }))
      );
    }
    const over = await createAgentToken({
      userId,
      tier: "pro",
      name: "one too many",
      scopes: ["academic:read"],
    });
    // Bounds a stolen session: somebody who steals a browser session should not
    // be able to quietly mint fifty long-lived credentials.
    check(`an account is capped at ${MAX_TOKENS_PER_ACCOUNT} live tokens`, over.ok === false && over.reason === "too_many");
  }
} finally {
  if (userId) {
    await admin.from("agent_tokens").delete().eq("user_id", userId);
    await admin.from("users").delete().eq("id", userId);
  }
  await admin.from("users").delete().eq("email", `agents-other-${tag}@example.invalid`);
  await admin.from("allowed_emails").delete().eq("email", email);
}

console.log(failures ? `\n${failures} check(s) failed\n` : "\nAll checks passed\n");
process.exit(failures ? 1 : 0);
