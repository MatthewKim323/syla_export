/**
 * When a Brain has gone quiet, and whether to say so.
 *
 * This is date arithmetic that decides whether a real person gets an email, so
 * it is wrong in two directions and both are bad. Too eager and Syla nags
 * students about courses that are fine, which trains them to ignore the message
 * that matters. Too shy and the product's worst failure stays invisible, which
 * is the entire reason any of this exists.
 *
 * Runs offline, in CI, with the clock pinned.
 *
 *   pnpm --filter web eval:health
 */
import {
  courseHealth,
  alertFor,
  maySend,
  mayFollowUp,
  healthSentence,
  STALE_AFTER_DAYS,
  GRACE_DAYS,
  ALERT_COOLDOWN_DAYS,
  ABANDONED_AFTER_DAYS,
  MIN_ALERT_GAP_DAYS,
  type CourseSyncFacts,
} from "@syla/core";

let failures = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

/** A fixed instant, so "six days ago" means the same thing on every machine. */
const NOW = new Date("2026-03-15T12:00:00.000Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

const course = (over: Partial<CourseSyncFacts> = {}): CourseSyncFacts => ({
  courseId: "c1",
  code: "CHEM 141",
  lastSyncedAt: daysAgo(1),
  brainStatus: "ready",
  createdAt: daysAgo(60),
  ...over,
});

console.log("\nOne course");
{
  check("synced today is fine", courseHealth(course({ lastSyncedAt: daysAgo(0) }), NOW).state === "fine");
  check("synced yesterday is fine", courseHealth(course(), NOW).state === "fine");

  /*
   * The boundary, asserted from both sides. An off-by-one here is a whole extra
   * day of silence, or a day of premature nagging, and neither is visible
   * without a test that names the exact edge.
   */
  const justUnder = courseHealth(course({ lastSyncedAt: daysAgo(STALE_AFTER_DAYS - 1) }), NOW);
  const exactly = courseHealth(course({ lastSyncedAt: daysAgo(STALE_AFTER_DAYS) }), NOW);
  check(`${STALE_AFTER_DAYS - 1} days is still fine`, justUnder.state === "fine");
  check(`${STALE_AFTER_DAYS} days is stale`, exactly.state === "stale");
  check("and it counts the days", exactly.daysSinceSync === STALE_AFTER_DAYS, `${exactly.daysSinceSync}`);

  // A failure names a cause; staleness only names a symptom. When both are true
  // the student should hear the more useful sentence.
  const both = courseHealth(course({ lastSyncedAt: daysAgo(30), brainStatus: "error" }), NOW);
  check("a failed sync outranks staleness", both.state === "failed");

  check(
    "an unknown status does not throw or mislead",
    courseHealth(course({ brainStatus: "something_new" }), NOW).state === "fine"
  );
}

console.log("\nA course that has never synced");
{
  /*
   * The grace period exists so the first alert a student ever receives is not
   * one that arrives moments after signup, blaming them for something they have
   * not had a chance to do.
   */
  const fresh = courseHealth(
    course({ lastSyncedAt: null, createdAt: daysAgo(GRACE_DAYS - 1) }),
    NOW
  );
  check("connected recently, so silence is not yet a fault", fresh.state === "fine");

  const old = courseHealth(course({ lastSyncedAt: null, createdAt: daysAgo(GRACE_DAYS) }), NOW);
  check("connected long enough ago that it is", old.state === "never");
  check("and there is no day count to report", old.daysSinceSync === null);

  // Missing creation date must not be treated as brand new, or a row from
  // before the column existed would be permanently exempt.
  check(
    "an unknown creation date is not a free pass",
    courseHealth(course({ lastSyncedAt: null, createdAt: null }), NOW).state === "never"
  );
}

console.log("\nWhat to tell one student");
{
  check("nothing, when there are no courses", alertFor([], NOW) === null);

  check(
    "nothing, when every course is healthy",
    alertFor([course(), course({ courseId: "c2" })], NOW) === null
  );

  const stale = alertFor(
    [course({ lastSyncedAt: daysAgo(9) }), course({ courseId: "c2", code: "MATH 210" })],
    NOW
  );
  check("only the courses that justify it", stale?.courses.length === 1, `${stale?.courses.length}`);
  check("and it is the right one", stale?.courses[0]?.code === "CHEM 141");
  check("classified as stale", stale?.kind === "sync_stale");

  /*
   * One message per account. Three courses that went quiet for the same reason
   * are one problem and one fix; three emails about it would read as a fault in
   * Syla rather than one it is reporting.
   */
  const many = alertFor(
    [
      course({ courseId: "a", code: "A", lastSyncedAt: daysAgo(8) }),
      course({ courseId: "b", code: "B", lastSyncedAt: daysAgo(20) }),
      course({ courseId: "c", code: "C", lastSyncedAt: daysAgo(12) }),
    ],
    NOW
  );
  check("all of them in one decision", many?.courses.length === 3);
  check("worst first", many?.courses.map((c) => c.code).join("") === "BCA", many?.courses.map((c) => c.code).join(""));

  // A failure anywhere makes the whole message about failures, because that is
  // the one with a cause the student can act on.
  const mixed = alertFor(
    [
      course({ courseId: "a", code: "A", lastSyncedAt: daysAgo(20) }),
      course({ courseId: "b", code: "B", brainStatus: "error" }),
    ],
    NOW
  );
  check("a failure sets the kind", mixed?.kind === "sync_failed");
  check("and the stale one is not folded in", mixed?.courses.length === 1);
}

console.log("\nCourses that are simply over");
{
  /*
   * The cutoff that makes alerting safe for a student who has never declared a
   * current term, where there is otherwise no way to tell this semester from
   * last year.
   */
  const finished = alertFor([course({ lastSyncedAt: daysAgo(ABANDONED_AFTER_DAYS) })], NOW);
  check(`${ABANDONED_AFTER_DAYS} days quiet reads as finished, not broken`, finished === null);

  const stillLive = alertFor([course({ lastSyncedAt: daysAgo(ABANDONED_AFTER_DAYS - 1) })], NOW);
  check("a day short of that is still worth saying", stillLive !== null);

  // The cutoff must not swallow a live course that happens to sit beside a dead
  // one, which is the shape every returning student's account has.
  const mixed = alertFor(
    [
      course({ courseId: "old", code: "OLD 100", lastSyncedAt: daysAgo(300) }),
      course({ courseId: "now", code: "NOW 200", lastSyncedAt: daysAgo(9) }),
    ],
    NOW
  );
  check("a dead course beside a live one drops out", mixed?.courses.length === 1, `${mixed?.courses.length}`);
  check("and the live one survives", mixed?.courses[0]?.code === "NOW 200");

  // A failure on a course nobody has touched in a year is still not news.
  const oldFailure = alertFor(
    [course({ lastSyncedAt: daysAgo(300), brainStatus: "error" })],
    NOW
  );
  check("even a failure is dropped once the course is over", oldFailure === null);
}

console.log("\nThe dedupe key");
{
  const a = alertFor([course({ courseId: "x", lastSyncedAt: daysAgo(9) })], NOW);
  const b = alertFor([course({ courseId: "x", lastSyncedAt: daysAgo(10) })], NOW);
  check("the same problem produces the same key", a?.dedupeKey === b?.dedupeKey, a?.dedupeKey);

  const withSecond = alertFor(
    [
      course({ courseId: "x", lastSyncedAt: daysAgo(9) }),
      course({ courseId: "y", code: "Y", lastSyncedAt: daysAgo(8) }),
    ],
    NOW
  );
  /*
   * The property the cooldown depends on. A second course breaking must produce
   * a different key, or the first one's quiet window silences news the student
   * has not heard.
   */
  check("a second broken course produces a different key", withSecond?.dedupeKey !== a?.dedupeKey);

  // Order of the input must not change identity, or the same problem would look
  // new every time the database returned rows in a different order.
  const reversed = alertFor(
    [
      course({ courseId: "y", code: "Y", lastSyncedAt: daysAgo(8) }),
      course({ courseId: "x", lastSyncedAt: daysAgo(9) }),
    ],
    NOW
  );
  check("and row order does not", reversed?.dedupeKey === withSecond?.dedupeKey);

  check(
    "the kind is part of it",
    alertFor([course({ courseId: "x", brainStatus: "error" })], NOW)?.dedupeKey !== a?.dedupeKey
  );
}

console.log("\nHow often");
{
  check("never sent before, so send", maySend(null, NOW));
  check("sent just now, so wait", !maySend(daysAgo(0), NOW));
  check(`${ALERT_COOLDOWN_DAYS - 1} days is still too soon`, !maySend(daysAgo(ALERT_COOLDOWN_DAYS - 1), NOW));
  check(`${ALERT_COOLDOWN_DAYS} days is long enough`, maySend(daysAgo(ALERT_COOLDOWN_DAYS), NOW));

  /*
   * The looser floor. Without it, the per-problem cooldown is a way to send
   * somebody several emails in one afternoon, each legitimately inside its own
   * window.
   */
  check("nothing sent yet, so no floor applies", mayFollowUp(null, NOW));
  check("something sent today blocks a follow-up", !mayFollowUp(daysAgo(0), NOW));
  check(`${MIN_ALERT_GAP_DAYS} day later is allowed`, mayFollowUp(daysAgo(MIN_ALERT_GAP_DAYS), NOW));

  check("a malformed timestamp does not silence us forever", maySend("not-a-date", NOW));
}

console.log("\nThe sentence a student reads");
{
  const stale = courseHealth(course({ lastSyncedAt: daysAgo(9) }), NOW);
  check("names the course and the number of days", healthSentence(stale) === "CHEM 141: no new material for 9 days.", healthSentence(stale));

  const failed = courseHealth(course({ brainStatus: "error" }), NOW);
  check("a failure says so plainly", healthSentence(failed).includes("did not finish"));

  const never = courseHealth(course({ lastSyncedAt: null, createdAt: daysAgo(30) }), NOW);
  // Not a digit test: course codes contain digits. The claim being checked is
  // that it does not invent a day count it does not have.
  check("and never-synced does not claim a duration", !healthSentence(never).includes("days"), healthSentence(never));
}

console.log(failures ? `\n${failures} check(s) failed\n` : "\nAll checks passed\n");
process.exit(failures ? 1 : 0);
