/**
 * The door.
 *
 * Admission is enforced by a database trigger rather than by application code,
 * deliberately: no route, no bug, and no future endpoint can route around it.
 * That makes it the single most load-bearing piece of logic in the product and
 * the one least visible in a diff, so it is tested against a real database
 * rather than reasoned about.
 *
 * Four rules, in strict order of authority:
 *
 *   1. an explicit ban outranks everything, open or closed
 *   2. the allowlist admits while the door is shut
 *   3. open signups admit everybody else
 *   4. closing the door never evicts anyone already inside
 *
 * Rule 1 is the one that would have gone wrong quietly. Opening signups without
 * it would have silently un-banned every account ever removed, which nobody
 * discovers until the person they banned turns up again.
 *
 * Hermetic, and it restores the signup setting in a `finally` whatever happens,
 * because leaving the door open after a failed test run would be the worst
 * possible side effect of a test.
 *
 *   pnpm --filter web eval:signups
 */
import { randomBytes } from "node:crypto";
import { createAdminClient } from "../src/lib/supabase/admin";

const admin = createAdminClient();

let failures = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

const tag = randomBytes(4).toString("hex");
const emails: string[] = [];

const setSignups = async (open: boolean) => {
  const { error } = await admin
    .from("service_settings")
    .update({ signups_open: open, updated_at: new Date().toISOString() })
    .eq("id", true);
  if (error) throw new Error(`could not set signups_open: ${error.message}`);
};

/** Create an account and report the status the trigger decided on. */
const create = async (label: string, patch: Record<string, unknown> = {}) => {
  const email = `signups-${label}-${tag}@example.invalid`;
  emails.push(email);
  const { data, error } = await admin
    .from("users")
    .insert({ email, tier: "free", ...patch })
    .select("id, access_status")
    .single();
  if (error) throw new Error(`could not create ${label}: ${error.message}`);
  return data as { id: string; access_status: string };
};

let originallyOpen = false;

try {
  console.log("\nSignup admission");

  const { data: before } = await admin
    .from("service_settings")
    .select("signups_open")
    .eq("id", true)
    .single();
  originallyOpen = before?.signups_open === true;
  console.log(`  (signups are currently ${originallyOpen ? "OPEN" : "closed"}; restored at the end)`);

  // --- closed: the historical behaviour, unchanged --------------------------
  await setSignups(false);
  {
    const stranger = await create("stranger-closed");
    check("a stranger is held while the door is shut", stranger.access_status === "pending", stranger.access_status);

    const invitedEmail = `signups-invited-${tag}@example.invalid`;
    emails.push(invitedEmail);
    await admin.from("allowed_emails").insert({ email: invitedEmail, note: "signups eval" });
    const { data: invited } = await admin
      .from("users")
      .insert({ email: invitedEmail, tier: "free" })
      .select("access_status")
      .single();
    check("but an invite still gets in", invited?.access_status === "approved", String(invited?.access_status));
    await admin.from("allowed_emails").delete().eq("email", invitedEmail);
  }

  // --- open: anybody may in ------------------------------------------------
  await setSignups(true);
  {
    const stranger = await create("stranger-open");
    check("opening the door admits a stranger", stranger.access_status === "approved", stranger.access_status);

    /*
     * The rule that makes opening signups safe to reverse.
     *
     * Without it, flipping this switch would silently reinstate every account
     * that had ever been removed. A ban is a deliberate operator action about a
     * specific person and must outrank a global setting.
     */
    const banned = await create("banned-open", { access_status: "denied" });
    check("but a ban still outranks an open door", banned.access_status === "denied", banned.access_status);

    // And it must survive an unrelated write to the row, since the trigger
    // fires on update as well as insert.
    await admin.from("users").update({ tier: "pro" }).eq("id", banned.id);
    const { data: stillBanned } = await admin
      .from("users")
      .select("access_status")
      .eq("id", banned.id)
      .single();
    check(
      "and survives a later update to that account",
      stillBanned?.access_status === "denied",
      String(stillBanned?.access_status)
    );
  }

  // --- closing again --------------------------------------------------------
  {
    const admitted = await create("admitted-before-close");
    await setSignups(false);

    const { data: after } = await admin
      .from("users")
      .select("access_status")
      .eq("id", admitted.id)
      .single();
    /*
     * Closing the door is a decision about who may arrive, never about who is
     * already inside. If shutting signups during a cost spike also cut off
     * every existing student, nobody would ever dare use the switch, and a
     * safety control nobody dares use is not a safety control.
     */
    check(
      "closing the door does not evict anyone already inside",
      after?.access_status === "approved",
      String(after?.access_status)
    );

    const late = await create("stranger-after-close");
    check("but new strangers are held again", late.access_status === "pending", late.access_status);
  }

  // --- the flag the sign-in screen reads ------------------------------------
  {
    await setSignups(true);
    const { data: open } = await admin.rpc("signups_are_open");
    check("signups_are_open() reports open", open === true);

    await setSignups(false);
    const { data: shut } = await admin.rpc("signups_are_open");
    check("and reports closed", shut === false);
  }
} finally {
  // Restore first, before anything else can fail. Leaving the door open after a
  // crashed test is the one side effect that actually matters here.
  try {
    await setSignups(originallyOpen);
  } catch {
    console.error("  COULD NOT RESTORE signups_open — check service_settings by hand");
  }
  for (const email of emails) {
    await admin.from("users").delete().eq("email", email);
    await admin.from("allowed_emails").delete().eq("email", email);
  }
}

console.log(failures ? `\n${failures} check(s) failed\n` : "\nAll checks passed\n");
process.exit(failures ? 1 : 0);
