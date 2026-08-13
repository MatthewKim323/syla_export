/**
 * When a Classroom Brain has quietly stopped being true.
 *
 * This is the failure Syla cannot see and a student cannot diagnose. Nothing
 * errors. The dashboard still lists the course, the assistant still answers,
 * and the answers are about a version of the class that stopped updating two
 * weeks ago. The student concludes Syla is wrong, which it is, and never learns
 * that the extension stopped running.
 *
 * Everything here is pure, for three reasons that all turned out to matter:
 * the dashboard, the alert job and the extension have to agree on the word
 * "stale" or the product contradicts itself; the arithmetic is worth testing
 * without a database; and the thresholds are product decisions that belong
 * somewhere a person can find them, not inlined in a cron job.
 *
 * The vocabulary deliberately reuses `status.ts`. Two names for one state is
 * two states as far as anybody reading is concerned.
 */

/**
 * Seven days, and the same seven days we tell Chrome Web Store reviewers.
 *
 * The permission justification for background sync says, in as many words,
 * that material goes stale within a week. Picking a different number here
 * would mean the product disagrees with its own filing, and the filing is the
 * one that was reasoned about in public.
 *
 * Deliberately not tier-dependent. A plan buys sync *frequency*, but a syllabus
 * does not change more slowly for somebody on the free tier, and an alert
 * threshold that varies by what you pay is impossible to explain.
 */
export const STALE_AFTER_DAYS = 7;

/**
 * How long a course gets to do nothing before silence is a symptom.
 *
 * A course connected this morning has never synced, and that is not a fault.
 * Without this grace period the first alert would fire at the worst possible
 * moment: immediately after signup, to somebody who has done nothing wrong.
 */
export const GRACE_DAYS = STALE_AFTER_DAYS;

/**
 * Past this, a quiet course reads as finished rather than broken.
 *
 * Nothing legitimate goes two months without a single new file, an
 * announcement, or a due date moving. A course that has is over, and the
 * student has moved on; telling them it stopped syncing is telling them
 * something they already know and do not care about.
 *
 * It also bounds the honest failure case. If the extension broke in week two
 * and was never fixed, they will already have had roughly eight weekly emails
 * about it. A ninth is not information, it is nagging.
 */
export const ABANDONED_AFTER_DAYS = 60;

/** At most one message about the *same problem* per account per week. */
export const ALERT_COOLDOWN_DAYS = 7;

/**
 * And at most one message about anything, per account, per day.
 *
 * The cooldown above is keyed on the specific problem, which is what lets a
 * student hear about a second course breaking the day after the first. Without
 * a second, looser floor that same property is a way to send somebody five
 * emails in an afternoon while every individual one is inside its own cooldown.
 */
export const MIN_ALERT_GAP_DAYS = 1;

const DAY_MS = 86_400_000;

export type SyncHealth =
  /** Synced recently enough to trust. */
  | "fine"
  /** The last sync did not finish. Loud, and actionable. */
  | "failed"
  /** Nothing has arrived in a week. Silent, and the reason for this file. */
  | "stale"
  /** Connected long enough ago that never having synced is itself the fault. */
  | "never";

export interface CourseSyncFacts {
  courseId: string;
  /** What the student calls it. Appears verbatim in the email. */
  code: string;
  lastSyncedAt: string | Date | null;
  /** The `brain_status` column. Unknown values degrade rather than throw. */
  brainStatus?: string | null;
  /** When the course was connected, so a new one is not accused of being stale. */
  createdAt?: string | Date | null;
}

export interface CourseHealth {
  courseId: string;
  code: string;
  state: SyncHealth;
  /** Whole days since the last successful sync, or null if there never was one. */
  daysSinceSync: number | null;
}

function toTime(value: string | Date | null | undefined): number | null {
  if (!value) return null;
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

const wholeDaysBetween = (from: number, to: number) => Math.floor((to - from) / DAY_MS);

/**
 * Classify one course.
 *
 * `now` is passed rather than read so this stays pure and so a test can put the
 * clock wherever it needs it.
 */
export function courseHealth(facts: CourseSyncFacts, now: Date): CourseHealth {
  const at = now.getTime();
  const synced = toTime(facts.lastSyncedAt);
  const created = toTime(facts.createdAt);

  const base: Pick<CourseHealth, "courseId" | "code"> = {
    courseId: facts.courseId,
    code: facts.code,
  };
  const daysSinceSync = synced === null ? null : wholeDaysBetween(synced, at);

  /*
   * A failed sync outranks staleness. Both may be true, and "the last sync did
   * not finish" is the more useful sentence: it names a cause, where "nothing
   * has arrived in a week" only names a symptom.
   */
  if (facts.brainStatus === "error") {
    return { ...base, state: "failed", daysSinceSync };
  }

  if (synced === null) {
    // Never synced. Only a fault once it has had a fair chance to.
    const age = created === null ? Number.POSITIVE_INFINITY : wholeDaysBetween(created, at);
    return { ...base, state: age >= GRACE_DAYS ? "never" : "fine", daysSinceSync: null };
  }

  return {
    ...base,
    state: (daysSinceSync ?? 0) >= STALE_AFTER_DAYS ? "stale" : "fine",
    daysSinceSync,
  };
}

export type AlertKind = "sync_failed" | "sync_stale";

export interface AlertDecision {
  kind: AlertKind;
  /** Only the courses that justify the message, worst first. */
  courses: CourseHealth[];
  /**
   * Identity of this alert for deduplication.
   *
   * Includes the courses involved, so a student whose second course breaks a
   * day later still hears about it rather than being silenced by the cooldown
   * from the first. Sorted so the same set always produces the same key.
   */
  dedupeKey: string;
}

/**
 * Decide what, if anything, to tell one student.
 *
 * One message per account rather than one per course. Three courses that all
 * went quiet for the same reason, which is that the extension stopped running,
 * is one problem and one fix, and three emails about it would read as a fault
 * in Syla rather than a fault it is reporting.
 */
export function alertFor(courses: CourseSyncFacts[], now: Date): AlertDecision | null {
  const assessed = courses.map((course) => courseHealth(course, now));

  /*
   * Anything quiet for months is dropped before anything else is decided.
   *
   * This is what makes the job safe for a student who has never declared a
   * current term, where there is no other basis for telling this semester's
   * courses from last year's.
   */
  const live = assessed.filter(
    (c) => c.daysSinceSync === null || c.daysSinceSync < ABANDONED_AFTER_DAYS
  );

  const failed = live.filter((c) => c.state === "failed");
  const quiet = live.filter((c) => c.state === "stale" || c.state === "never");

  /*
   * A student with no courses is not unhealthy, they are unactivated. That is a
   * different message with a different tone, and sending this one would tell
   * somebody who has not started that something they never set up is broken.
   */
  if (!assessed.length) return null;

  const chosen = failed.length ? failed : quiet;
  if (!chosen.length) return null;

  const kind: AlertKind = failed.length ? "sync_failed" : "sync_stale";

  // Worst first, so the email leads with the course that has been wrong longest.
  const ordered = [...chosen].sort((a, b) => (b.daysSinceSync ?? Infinity) - (a.daysSinceSync ?? Infinity));

  const dedupeKey = [kind, ...ordered.map((c) => c.courseId).sort()].join(":");

  return { kind, courses: ordered, dedupeKey };
}

/**
 * Whether enough time has passed to send this again.
 *
 * Absent `lastSentAt` means it has never been sent, which is always allowed.
 * The comparison is inclusive so a job that runs at a slightly different minute
 * each day does not skip a week.
 */
export function maySend(lastSentAt: string | Date | null | undefined, now: Date): boolean {
  const last = toTime(lastSentAt);
  if (last === null) return true;
  return wholeDaysBetween(last, now.getTime()) >= ALERT_COOLDOWN_DAYS;
}

/**
 * Whether anything at all may be sent to this account right now.
 *
 * Applied against the most recent message of *any* kind, as the floor that
 * stops a student with several independently-breaking courses from being
 * emailed repeatedly in one day.
 */
export function mayFollowUp(lastAnySentAt: string | Date | null | undefined, now: Date): boolean {
  const last = toTime(lastAnySentAt);
  if (last === null) return true;
  return wholeDaysBetween(last, now.getTime()) >= MIN_ALERT_GAP_DAYS;
}

/**
 * The sentence a student reads, for one course.
 *
 * Lives here rather than in a template so the dashboard and the email cannot
 * describe the same state differently.
 */
export function healthSentence(course: CourseHealth): string {
  switch (course.state) {
    case "failed":
      return `${course.code}: the last sync did not finish.`;
    case "never":
      return `${course.code}: nothing has ever synced.`;
    case "stale":
      return course.daysSinceSync === null
        ? `${course.code}: no new material in a while.`
        : `${course.code}: no new material for ${course.daysSinceSync} days.`;
    case "fine":
      return `${course.code}: up to date.`;
  }
}
