import "server-only";
import {
  alertFor,
  healthSentence,
  maySend,
  mayFollowUp,
  type AlertDecision,
  type AlertKind,
  type CourseSyncFacts,
} from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { currentCourseIds } from "@/lib/academic";
import { send, unsubscribeUrl, emailConfigured, type SendResult } from "@/lib/email";
import { report } from "@/lib/observe";

/**
 * Telling a student their coursework stopped arriving.
 *
 * The job is small and the failure modes are not. A daily loop that decides who
 * to email is one bad deploy away from mailing everybody every day, so the
 * order of operations here is deliberate and worth stating:
 *
 *   decide → check the ledger → send → *then* record
 *
 * Recording after a confirmed send is what makes this safe to run twice. If the
 * provider is unreachable, nothing is written, and the next run tries again
 * rather than believing it already succeeded. If the send is skipped because no
 * provider is configured, nothing is written either — otherwise the first run
 * in an unconfigured environment would silently consume the cooldown and
 * suppress the real message a week later.
 *
 * Scoped to the current term throughout. A student does not want to hear in
 * July that a course they finished in May stopped syncing, and an alert that
 * arrives about something the reader has already moved on from teaches them to
 * ignore the next one.
 */

/** Nobody is mailed more than this in one run, however wrong the query is. */
const MAX_PER_RUN = 500;

export interface AlertRun {
  considered: number;
  sent: number;
  skipped: number;
  failed: number;
  /** True when the cap stopped the run early, so a truncated sweep never reads as a complete one. */
  capped: boolean;
  /** Set when nothing could be sent at all, so the caller can say why. */
  inert?: "no_provider" | "no_site_url";
}

interface Candidate {
  userId: string;
  email: string;
  unsubscribeToken: string;
}

const SUBJECTS: Record<AlertKind, (courses: number) => string> = {
  sync_failed: (n) =>
    n === 1 ? "A course did not finish syncing" : `${n} courses did not finish syncing`,
  sync_stale: (n) =>
    n === 1 ? "One of your classes has gone quiet" : `${n} of your classes have gone quiet`,
};

/**
 * Why this matters, in the student's terms.
 *
 * Deliberately not "an error occurred". The consequence is the point: the
 * assistant is still answering, and it is answering from an old copy. A student
 * who does not know that has no reason to act.
 */
const EXPLANATION: Record<AlertKind, string> = {
  sync_failed:
    "Syla could not finish reading these from Canvas, so anything added since is missing. ChatGPT will still answer, using the older material it already has.",
  sync_stale:
    "Nothing new has arrived from Canvas for these, which usually means the Syla extension has not run in a while. ChatGPT will still answer, using material that may now be out of date.",
};

const FIX =
  "Opening Canvas in the browser where Syla is installed is usually enough. If that does not do it, the Health page shows the reason and can run a sync by hand.";

function renderText(decision: AlertDecision, origin: string, unsubscribe: string): string {
  const lines = decision.courses.map((course) => `  - ${healthSentence(course)}`);
  return [
    EXPLANATION[decision.kind],
    "",
    ...lines,
    "",
    FIX,
    "",
    `Health: ${origin}/health`,
    "",
    "--",
    `Stop these emails: ${unsubscribe}`,
  ].join("\n");
}

/**
 * Escaped because course codes come from Canvas, which is to say from strings
 * somebody else controls. A course named with a stray angle bracket must not
 * become markup in a message we send.
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderHtml(decision: AlertDecision, origin: string, unsubscribe: string): string {
  /*
   * Inline styles and a table-free layout on purpose. Mail clients strip
   * <style> blocks, and the message is six lines: anything more elaborate is
   * more ways for it to render badly somewhere nobody tested.
   */
  const items = decision.courses
    .map(
      (course) =>
        `<li style="margin:0 0 6px">${escapeHtml(healthSentence(course))}</li>`
    )
    .join("");

  return [
    `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1a1917;max-width:520px">`,
    `<p style="margin:0 0 14px">${escapeHtml(EXPLANATION[decision.kind])}</p>`,
    `<ul style="margin:0 0 16px;padding-left:20px">${items}</ul>`,
    `<p style="margin:0 0 18px">${escapeHtml(FIX)}</p>`,
    `<p style="margin:0 0 22px"><a href="${origin}/health" style="color:#4a4ac9">Open Health</a></p>`,
    `<p style="margin:0;font-size:12px;color:#8b8780">`,
    `<a href="${unsubscribe}" style="color:#8b8780">Stop these emails</a>`,
    `</p>`,
    `</div>`,
  ].join("");
}

/**
 * Find, decide, send, record.
 *
 * Returns counts rather than logging them, so the cron route reports one
 * structured line and an eval can assert on the same numbers.
 */
export interface DispatchOptions {
  /** Pinned by tests so "nine days ago" means the same thing on every run. */
  now?: Date;
  /**
   * How a message actually leaves.
   *
   * Injectable for exactly one reason: without it, none of the logic below can
   * be tested. Production has no provider configured yet, so the real `send`
   * short-circuits, and the parts worth testing — who is chosen, what the
   * cooldown suppresses, whether a second run repeats itself — would never run
   * at all. A test that cannot reach the code it is testing is not a test.
   *
   * Nothing in production passes this.
   */
  sender?: typeof send;
}

export async function dispatchSyncAlerts(options: DispatchOptions = {}): Promise<AlertRun> {
  const now = options.now ?? new Date();
  const deliver = options.sender ?? send;
  const run: AlertRun = { considered: 0, sent: 0, skipped: 0, failed: 0, capped: false };
  const admin = createAdminClient();

  /*
   * Composed before the loop, because a message that cannot carry a working
   * unsubscribe link must not be sent at all. Failing here costs one log line;
   * failing per-student would mean discovering it 500 times.
   */
  const probe = unsubscribeUrl("probe");
  if (!probe) {
    report(new Error("no canonical origin, so no unsubscribe link could be built"), {
      code: "alerts_no_site_url",
    });
    return { ...run, inert: "no_site_url" };
  }
  const origin = new URL(probe).origin;

  // Skipped when a sender was injected: the check is about the real provider,
  // and a test supplying its own delivery has already answered the question.
  if (!options.sender && !emailConfigured()) {
    // Reported, not thrown. An unconfigured environment should say so once and
    // do nothing, which is exactly what CI and local development want.
    return { ...run, inert: "no_provider" };
  }

  const { data: candidates, error } = await admin
    .from("users")
    .select("id, email, unsubscribe_token")
    .eq("access_status", "approved")
    .eq("alerts_enabled", true)
    .limit(MAX_PER_RUN + 1);

  if (error) {
    report(new Error(error.message), { code: "alerts_query_failed" });
    return run;
  }

  const people: Candidate[] = (candidates ?? []).slice(0, MAX_PER_RUN).map((row) => ({
    userId: row.id as string,
    email: row.email as string,
    unsubscribeToken: row.unsubscribe_token as string,
  }));
  run.capped = (candidates ?? []).length > MAX_PER_RUN;

  for (const person of people) {
    try {
      const decision = await decideFor(admin, person.userId, now);
      if (!decision) continue;

      run.considered++;

      /*
       * Two gates, asking different questions.
       *
       * The cooldown is keyed on the *specific* problem, which is the property
       * that lets a student hear about a second course breaking the day after
       * the first rather than being silenced by the first one's quiet window.
       *
       * The floor is keyed on nothing at all. It is what stops that same
       * property from becoming a way to send five emails in an afternoon, each
       * of them legitimately inside its own cooldown.
       */
      const [{ data: sameProblem }, { data: anything }] = await Promise.all([
        admin
          .from("notifications")
          .select("sent_at")
          .eq("user_id", person.userId)
          .eq("dedupe_key", decision.dedupeKey)
          .order("sent_at", { ascending: false })
          .limit(1),
        admin
          .from("notifications")
          .select("sent_at")
          .eq("user_id", person.userId)
          .order("sent_at", { ascending: false })
          .limit(1),
      ]);

      if (!maySend(sameProblem?.[0]?.sent_at as string | undefined, now)) {
        run.skipped++;
        continue;
      }
      if (!mayFollowUp(anything?.[0]?.sent_at as string | undefined, now)) {
        run.skipped++;
        continue;
      }

      const unsubscribe = unsubscribeUrl(person.unsubscribeToken);
      if (!unsubscribe) {
        run.skipped++;
        continue;
      }

      const subject = SUBJECTS[decision.kind](decision.courses.length);
      const result: SendResult = await deliver({
        to: person.email,
        subject,
        text: renderText(decision, origin, unsubscribe),
        html: renderHtml(decision, origin, unsubscribe),
        unsubscribeUrl: unsubscribe,
      });

      if (result.status === "sent") {
        // Only now. See the note at the top of the file: recording an attempt
        // rather than a success is how a cooldown swallows the message it was
        // meant to pace.
        await admin.from("notifications").insert({
          user_id: person.userId,
          kind: decision.kind,
          dedupe_key: decision.dedupeKey,
          subject,
          /*
           * The job's own clock, not the database's `now()`.
           *
           * Every cooldown below is measured against `now`, so recording a
           * different instant means the job compares its decisions to a
           * timeline it is not running on. Harmless while the two agree, and
           * silently wrong the moment they do not.
           */
          sent_at: now.toISOString(),
        });
        run.sent++;
      } else if (result.status === "failed") {
        run.failed++;
      } else {
        run.skipped++;
      }
    } catch (cause) {
      // One student's bad data must not stop the rest from being told.
      run.failed++;
      report(cause, { code: "alert_dispatch_failed", userId: person.userId });
    }
  }

  return run;
}

/** What, if anything, this student should hear about right now. */
async function decideFor(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  now: Date
): Promise<AlertDecision | null> {
  const currentIds = await currentCourseIds(admin, userId);

  let query = admin
    .from("courses")
    .select("id, code, name, last_synced_at, brain_status, created_at")
    .eq("user_id", userId);

  /*
   * Three cases, and the last one used to be wrong.
   *
   *   a term with courses  scope to it
   *   a term with none     nothing is in season, so there is nothing to say
   *   no term at all       every course, bounded by the abandonment cutoff
   *
   * That third branch previously fell through to an unscoped query while a
   * comment above it claimed the opposite, because `currentIds !== null` is
   * false precisely when `currentIds` is null. A student who had never declared
   * a term would have been emailed about every course they ever connected,
   * including ones finished years ago. The cutoff in `alertFor` is what makes
   * the fallback defensible rather than merely convenient.
   */
  if (currentIds?.length) query = query.in("id", currentIds);
  else if (currentIds !== null) return null;

  const { data } = await query;
  if (!data?.length) return null;

  const facts: CourseSyncFacts[] = data.map((course) => ({
    courseId: course.id as string,
    // Falls back to the name, because a course with no code still has to be
    // nameable in a sentence a student reads.
    code: (course.code as string | null) ?? (course.name as string),
    lastSyncedAt: course.last_synced_at as string | null,
    brainStatus: course.brain_status as string | null,
    createdAt: course.created_at as string,
  }));

  return alertFor(facts, now);
}
