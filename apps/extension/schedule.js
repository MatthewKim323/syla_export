/**
 * When background sync is allowed to run.
 *
 * Separated from background.js so it can be tested. The extension has no build
 * step, so this attaches to globalThis and the test loads this exact file
 * rather than a copy of its logic.
 *
 * Three ideas, and each exists because of something a Canvas admin or a
 * professor could otherwise notice:
 *
 *   1. Every four to six hours, not hourly. Nothing in a course changes
 *      hourly: a professor posts slides twice a week. Hourly polling is four
 *      to six times the requests for no additional freshness, and it costs
 *      nothing to slow down because a sync with no new content makes no model
 *      calls at all.
 *
 *   2. Jittered. A request landing exactly on the hour, forever, is the
 *      clearest signature automation has. The interval is randomised across
 *      the window so consecutive syncs never line up.
 *
 *   3. Quiet hours. Requests at 4am with no browsing around them are the least
 *      human-looking traffic possible, and nothing posted overnight is needed
 *      before morning.
 *
 * The plan's own floor still applies. Free syncs twice a day, and quiet mode
 * must not make that more frequent.
 */

const SYLA_SYNC_MIN_HOURS = 4;
const SYLA_SYNC_MAX_HOURS = 6;

/** Local hours during which no sync runs. Start inclusive, end exclusive. */
const SYLA_QUIET_START_HOUR = 1;
const SYLA_QUIET_END_HOUR = 7;

const SYLA_HOUR_MS = 60 * 60 * 1000;

/** True while the local clock is inside the quiet window. */
function sylaInQuietHours(now) {
  const hour = now.getHours();
  return hour >= SYLA_QUIET_START_HOUR && hour < SYLA_QUIET_END_HOUR;
}

/**
 * Pick when the next sync should happen.
 *
 * Randomised across the window, then raised to the plan's floor if that is
 * longer. Returns an epoch milliseconds value.
 */
function sylaNextSyncAt({ now, planFloorMinutes, random = Math.random }) {
  const span = (SYLA_SYNC_MAX_HOURS - SYLA_SYNC_MIN_HOURS) * SYLA_HOUR_MS;
  const jittered = SYLA_SYNC_MIN_HOURS * SYLA_HOUR_MS + random() * span;
  const floor = (planFloorMinutes ?? 0) * 60 * 1000;
  return now.getTime() + Math.max(jittered, floor);
}

/**
 * Decide whether this alarm should sync.
 *
 * Returns a reason rather than a bare boolean so the caller can record why
 * nothing happened. A background job that silently declines to run is
 * indistinguishable from one that is broken.
 */
function sylaSyncDecision({
  now,
  nextSyncAt,
  enabled,
  sourceEnabled = true,
  hasToken,
  hasCourses,
  hasPermission,
}) {
  if (!sourceEnabled) return { sync: false, reason: "paused in Connections" };
  if (!enabled) return { sync: false, reason: "auto-sync off" };
  if (!hasToken) return { sync: false, reason: "signed out" };
  if (!hasCourses) return { sync: false, reason: "no classes selected" };
  if (!hasPermission) return { sync: false, reason: "permission revoked" };

  // Checked before the schedule so a sync due at 3am waits for morning rather
  // than firing the moment the window opens and then again on schedule.
  if (sylaInQuietHours(now)) return { sync: false, reason: "quiet hours" };

  if (nextSyncAt && now.getTime() < nextSyncAt) {
    return { sync: false, reason: "not due yet" };
  }
  return { sync: true, reason: "due" };
}

globalThis.sylaNextSyncAt = sylaNextSyncAt;
globalThis.sylaSyncDecision = sylaSyncDecision;
globalThis.sylaInQuietHours = sylaInQuietHours;
globalThis.SYLA_SYNC_WINDOW_HOURS = [SYLA_SYNC_MIN_HOURS, SYLA_SYNC_MAX_HOURS];
