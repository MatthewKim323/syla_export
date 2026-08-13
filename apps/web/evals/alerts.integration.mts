/**
 * Who gets emailed, and who does not, against a real database.
 *
 * The offline suite proves the arithmetic. This one proves the parts that only
 * exist once there are rows: term scoping, the preference, the ledger, and the
 * question that matters most for a job on a daily timer, which is what happens
 * the second time it runs.
 *
 * Nothing here can send a real message. Delivery is injected, and the account
 * is at `.invalid` besides, which the email layer refuses independently.
 *
 * Hermetic: its own accounts and courses, deleted in a `finally`.
 *
 *   pnpm --filter web eval:alerts
 */
import { randomBytes } from "node:crypto";
import { ALERT_COOLDOWN_DAYS } from "@syla/core";
import { createAdminClient } from "../src/lib/supabase/admin";
import { dispatchSyncAlerts } from "../src/lib/alerts";
import type { Message, SendResult } from "../src/lib/email";

/*
 * Pinned like the clock is.
 *
 * `siteOrigin()` reads this, and without it the job refuses to send at all
 * rather than compose an unsubscribe link that resolves to nothing. That is the
 * correct production behaviour and it makes every assertion below vacuous, so
 * the eval supplies the environment it is testing against.
 */
(process.env as Record<string, string>).NEXT_PUBLIC_SITE_URL = "https://usesyla.app";

const admin = createAdminClient();

let failures = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

const tag = randomBytes(4).toString("hex");
const email = `alerts-${tag}@example.invalid`;

const NOW = new Date("2026-03-15T12:00:00.000Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

/**
 * Records instead of sending, and reports success so the ledger is exercised.
 *
 * `run` throws if the job declined to do anything at all. Without that, half
 * this file passes for the wrong reason: "an unsubscribed student is not
 * emailed" is equally true when nothing could be emailed to anybody, and a
 * suite full of assertions that hold vacuously is worse than no suite, because
 * it reports confidence it has not earned.
 */
function recorder() {
  const sent: Message[] = [];
  const sender = async (message: Message): Promise<SendResult> => {
    sent.push(message);
    return { status: "sent", id: `fake-${sent.length}` };
  };
  const run = async (now: Date) => {
    const result = await dispatchSyncAlerts({ now, sender });
    if (result.inert) throw new Error(`dispatch was inert (${result.inert}); assertions would be vacuous`);
    return result;
  };
  return { sent, sender, run };
}

let userId: string | null = null;
let termId: string | null = null;

try {
  console.log("\nSync alerts");

  await admin.from("allowed_emails").insert({ email, note: "alerts eval" });
  const { data: created, error } = await admin
    .from("users")
    .insert({ email, tier: "pro", access_status: "approved" })
    .select("id, unsubscribe_token")
    .single();
  if (error || !created) throw new Error(`could not create account: ${error?.message}`);
  userId = created.id as string;

  check("every account gets an unsubscribe token", Boolean(created.unsubscribe_token));

  // A current term, because everything below is scoped to one. Without it the
  // job deliberately declines to guess what is in season.
  const { data: term } = await admin
    .from("academic_terms")
    .insert({ user_id: userId, label: `Spring ${tag}`, status: "current" })
    .select("id")
    .single();
  // Asserted rather than assumed. This insert silently failed on a wrong column
  // name, which left the account with no current term at all and quietly turned
  // the term-scoping test into a test of something else entirely.
  if (!term?.id) throw new Error("could not create the current term");
  termId = term.id as string;

  const addCourse = async (code: string, lastSyncedAt: string | null, brainStatus = "ready") => {
    const { data } = await admin
      .from("courses")
      .insert({
        user_id: userId,
        code,
        name: `${code} course`,
        academic_term_id: termId,
        last_synced_at: lastSyncedAt,
        brain_status: brainStatus,
        created_at: daysAgo(60),
      })
      .select("id")
      .single();
    return data?.id as string;
  };

  // --- a healthy account hears nothing ---------------------------------------
  {
    const fresh = await addCourse("FRESH 101", daysAgo(1));
    const { sent, run } = recorder();
    const result = await run(NOW);

    check("a recently synced course produces no email", sent.length === 0, `${sent.length}`);
    check("and nothing is recorded", result.sent === 0);
    await admin.from("courses").delete().eq("id", fresh);
  }

  // --- a stale course is reported --------------------------------------------
  let staleCourse = "";
  {
    staleCourse = await addCourse("CHEM 141", daysAgo(9));
    const { sent, run } = recorder();
    await run(NOW);

    const mine = sent.filter((m) => m.to === email);
    check("a course quiet for nine days is reported", mine.length === 1, `${mine.length}`);

    const message = mine[0];
    check("addressed to the student", message?.to === email);
    check("the subject says what happened", Boolean(message?.subject?.includes("gone quiet")), message?.subject);
    check("the course is named in the body", Boolean(message?.text.includes("CHEM 141")));
    check("the number of days is there", Boolean(message?.text.includes("9 days")));

    /*
     * The consequence, not the mechanism. A student who is told only that a
     * sync failed has no reason to act; the reason to act is that their
     * assistant is still answering, from an old copy.
     */
    check("it explains why it matters", Boolean(message?.text.includes("out of date")));

    // Both parts, always. A message with no text/plain is unreadable in some
    // clients and looks like spam to others.
    check("there is an HTML part", Boolean(message?.html?.includes("<")));
    check("and a plain text part", Boolean(message?.text) && !message!.text.includes("<div"));

    check("and an unsubscribe link", Boolean(message?.unsubscribeUrl?.includes("/api/unsubscribe")));
    check("which carries this student's token", Boolean(message?.unsubscribeUrl?.includes(created.unsubscribe_token as string)));
  }

  // --- and recorded, exactly once --------------------------------------------
  {
    const { data: ledger } = await admin
      .from("notifications")
      .select("kind, dedupe_key, subject")
      .eq("user_id", userId);

    check("the send is written to the ledger", ledger?.length === 1, `${ledger?.length}`);
    check("with the kind", ledger?.[0]?.kind === "sync_stale");

    /*
     * The property that matters for anything on a timer. A job that emails
     * again every morning because it forgot what it already said is worse than
     * one that never runs.
     */
    const { sent, run } = recorder();
    const result = await run(NOW);
    check("running it again sends nothing", sent.filter((m) => m.to === email).length === 0);
    check("and counts it as skipped", result.skipped >= 1);

    const { data: after } = await admin.from("notifications").select("id").eq("user_id", userId);
    check("the ledger did not grow", after?.length === 1, `${after?.length}`);
  }

  // --- the cooldown expires ---------------------------------------------------
  {
    const later = new Date(NOW.getTime() + ALERT_COOLDOWN_DAYS * 86_400_000);
    const { sent, run } = recorder();
    await run(later);
    check(
      `after ${ALERT_COOLDOWN_DAYS} days the same problem may be raised again`,
      sent.filter((m) => m.to === email).length === 1
    );
  }

  // --- a failure outranks, and reads differently -------------------------------
  {
    await admin.from("notifications").delete().eq("user_id", userId);
    await admin.from("courses").update({ brain_status: "error" }).eq("id", staleCourse);

    const { sent, run } = recorder();
    await run(NOW);

    const message = sent.find((m) => m.to === email);
    check("a failed sync is reported as a failure", Boolean(message?.subject?.includes("did not finish")), message?.subject);

    const { data: ledger } = await admin
      .from("notifications")
      .select("kind")
      .eq("user_id", userId);
    check("and recorded under its own kind", ledger?.[0]?.kind === "sync_failed");

    await admin.from("courses").update({ brain_status: "ready" }).eq("id", staleCourse);
    await admin.from("notifications").delete().eq("user_id", userId);
  }

  // --- the preference is honoured ---------------------------------------------
  {
    await admin.from("users").update({ alerts_enabled: false }).eq("id", userId);

    const { sent, run } = recorder();
    await run(NOW);
    /*
     * The assertion the whole unsubscribe path exists for. A preference that is
     * saved and then ignored is worse than one that was never offered, because
     * the student has been told the matter is settled.
     */
    check("an unsubscribed student is not emailed", sent.filter((m) => m.to === email).length === 0);

    await admin.from("users").update({ alerts_enabled: true }).eq("id", userId);
  }

  // --- admission is re-read ----------------------------------------------------
  {
    /*
     * `denied` rather than `pending`, and that is not a shortcut.
     *
     * A trigger, `enforce_user_allowlist`, recomputes this column on every
     * write: an allowlisted address, or open signups, forces it back to
     * approved. Writing `pending` here silently produced an approved account
     * and an assertion that passed for no reason. A ban is the one state that
     * wins whether signups are open or closed, so it is the only unadmitted
     * state this account can actually be put into, and it exercises exactly the
     * filter being tested.
     */
    await admin.from("users").update({ access_status: "denied" }).eq("id", userId);

    const { data: confirmed } = await admin
      .from("users")
      .select("access_status")
      .eq("id", userId)
      .single();
    // Asserted, because the trigger already turned one of these setups into a
    // no-op once without saying so.
    check("the account really is unadmitted", confirmed?.access_status === "denied", String(confirmed?.access_status));

    const { sent, run } = recorder();
    await run(NOW);
    check("an account not admitted is not emailed", sent.filter((m) => m.to === email).length === 0);

    await admin.from("users").update({ access_status: "approved" }).eq("id", userId);
  }

  // --- last term is not this term ----------------------------------------------
  {
    /*
     * Nobody wants to hear in July that a course they finished in May stopped
     * syncing. An alert about something the reader has moved on from teaches
     * them to ignore the next one.
     */
    const { data: past, error: pastError } = await admin
      .from("academic_terms")
      .insert({ user_id: userId, label: `Fall ${tag}`, status: "archived" })
      .select("id")
      .single();

    if (!past?.id) throw new Error(`could not create a past term: ${pastError?.message}`);

    const { data: oldCourse } = await admin
      .from("courses")
      .insert({
        user_id: userId,
        code: "HIST 100",
        name: "Finished course",
        academic_term_id: past?.id,
        last_synced_at: daysAgo(120),
        brain_status: "ready",
        created_at: daysAgo(300),
      })
      .select("id")
      .single();

    await admin.from("courses").update({ last_synced_at: daysAgo(1) }).eq("id", staleCourse);

    const { sent, run } = recorder();
    await run(NOW);
    const leaked = sent.filter((m) => m.to === email);
    check(
      "a course from a finished term is left alone",
      leaked.length === 0,
      leaked.map((m) => `${m.subject} :: ${m.text.split("\n").filter((l) => l.trim().startsWith("-")).join(" ")}`).join(" | ")
    );

    await admin.from("courses").delete().eq("id", oldCourse?.id);
    await admin.from("academic_terms").delete().eq("id", past?.id);
  }

  // --- the real sender refuses this address ------------------------------------
  {
    /*
     * Belt and braces. Every account in this file is at `.invalid`, and the
     * email layer rejects those independently of anything the caller does, so
     * even a future test that forgets to inject a sender cannot mail anybody.
     */
    const { deliverable } = await import("../src/lib/email");
    check("test addresses are undeliverable by construction", !deliverable(email));
    check("and a real one is not", deliverable("student@berkeley.edu"));
  }
} finally {
  if (userId) {
    await admin.from("notifications").delete().eq("user_id", userId);
    await admin.from("courses").delete().eq("user_id", userId);
    await admin.from("academic_terms").delete().eq("user_id", userId);
    await admin.from("users").delete().eq("id", userId);
  }
  await admin.from("allowed_emails").delete().eq("email", email);
}

console.log(failures ? `\n${failures} check(s) failed\n` : "\nAll checks passed\n");
process.exit(failures ? 1 : 0);
