/**
 * Service worker.
 *
 * Two jobs, both of which exist because the popup dies the moment it loses
 * focus:
 *
 *   1. Finish a sign-in the popup could not. Its polling loop is destroyed when
 *      focus moves to the Syla tab, so this picks up the outstanding approval
 *      and the student usually finds the extension already connected.
 *
 *   2. Keep courses current. Course material goes stale within a week and
 *      nobody re-syncs by hand, which is the difference between a demo and
 *      something a student keeps using.
 *
 * WHY BACKGROUND SYNC NEEDS A PERMISSION THE INSTALL DOES NOT ASK FOR:
 * `activeTab` grants access to a tab only after the student clicks the toolbar
 * icon. An alarm has no user gesture, so scripting into a Canvas tab from here
 * fails. Unattended sync therefore requires a host permission for the
 * student's own Canvas origin, which is requested at runtime, from the popup,
 * on a click, and only for the one origin they actually use.
 *
 * That keeps the default install narrow, which is both the honest position and
 * the one the store listing describes. Without the grant there is no
 * background sync and the badge asks them to open the popup, rather than
 * failing silently at 3am.
 */

importScripts("config.js", "schedule.js", "collector.js", "sync.js");

const CLAIM_ALARM = "syla-claim-pending";
const SYNC_ALARM = "syla-background-sync";

/**
 * How often to wake and consider syncing.
 *
 * Deliberately much more often than the sync interval. Waking is free; the
 * decision to actually sync is made in schedule.js, which spreads syncs across
 * a four to six hour window and skips quiet hours. Checking on a coarse alarm
 * and deciding on a fine clock is what lets the sync time be jittered at all,
 * because an alarm period is fixed once created.
 */
const SYNC_CHECK_MINUTES = 30;

/** Fallback when the server has not told us the plan's floor yet. */
const DEFAULT_MIN_SYNC_MINUTES = 720;

function scheduleAlarms() {
  chrome.alarms.create(CLAIM_ALARM, { periodInMinutes: 0.5 });
  chrome.alarms.create(SYNC_ALARM, { periodInMinutes: SYNC_CHECK_MINUTES });
}

chrome.runtime.onInstalled.addListener(scheduleAlarms);
chrome.runtime.onStartup.addListener(scheduleAlarms);

function badge(text, color = "#2563eb") {
  chrome.action.setBadgeText({ text });
  if (text) chrome.action.setBadgeBackgroundColor({ color });
}

// --- sign-in ---------------------------------------------------------------
async function claimPending() {
  const { pendingState, device } = await chrome.storage.local.get(["pendingState", "device"]);
  if (!pendingState || device?.token) return;

  try {
    const res = await fetch(`${globalThis.SYLA_API}/api/devices/pair`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: pendingState, label: "Chrome" }),
    });

    if (res.ok) {
      const body = await res.json();
      await chrome.storage.local.set({
        device: { id: body.deviceId, token: body.token, connectedAt: new Date().toISOString() },
      });
      await chrome.storage.local.remove("pendingState");
      // A badge is the only signal available with the popup closed.
      badge("ok");
      return;
    }

    // 404 means not approved yet, which is the normal case. Anything else means
    // the state is spent or expired, so stop retrying it forever.
    if (res.status !== 404) await chrome.storage.local.remove("pendingState");
  } catch {
    // Syla unreachable. Try again on the next alarm.
  }
}

// --- background sync -------------------------------------------------------

/**
 * Whether the student has actually granted their Canvas origin.
 *
 * Checked every time rather than trusted from storage, because a permission can
 * be revoked from Chrome's own settings without the extension being told.
 */
async function grantedOrigin() {
  const { canvasOrigin } = await chrome.storage.local.get("canvasOrigin");
  if (!canvasOrigin) return null;
  const has = await chrome.permissions.contains({ origins: [`${canvasOrigin}/*`] });
  return has ? canvasOrigin : null;
}

async function backgroundSync() {
  const { device, selectedCourses, autoSync, nextSyncAt, minSyncMinutes, canvasOrigin } =
    await chrome.storage.local.get([
      "device",
      "selectedCourses",
      "autoSync",
      "nextSyncAt",
      "minSyncMinutes",
      "canvasOrigin",
    ]);

  const origin = await grantedOrigin();

  const decision = globalThis.sylaSyncDecision({
    now: new Date(),
    nextSyncAt,
    enabled: Boolean(autoSync),
    hasToken: Boolean(device?.token),
    hasCourses: Boolean(selectedCourses?.length),
    hasPermission: Boolean(origin),
  });

  if (!decision.sync) {
    // The grant being gone is the one refusal worth acting on: retrying a
    // permission we no longer hold every thirty minutes achieves nothing, and
    // the student needs to know their auto-sync stopped.
    if (decision.reason === "permission revoked" && autoSync && canvasOrigin) {
      await chrome.storage.local.set({ autoSync: false });
      badge("!", "#b45309");
    }
    return;
  }

  badge("...", "#2563eb");
  try {
    const summary = await globalThis.sylaRunSync({
      token: device.token,
      selected: selectedCourses,
      origin,
      on: () => {},
    });

    await chrome.storage.local.set({
      lastSyncAt: new Date().toISOString(),
      // Scheduled forward from completion, not from when it was due, so a
      // laptop that was closed for a day does not immediately fire a backlog.
      nextSyncAt: globalThis.sylaNextSyncAt({
        now: new Date(),
        planFloorMinutes: minSyncMinutes ?? DEFAULT_MIN_SYNC_MINUTES,
      }),
      lastRun: {
        at: new Date().toISOString(),
        status: summary.errors.length ? "partial" : "ok",
        synced: summary.synced,
        total: summary.total,
        embedded: summary.embedded ?? 0,
        background: true,
        errors: summary.errors.slice(0, 3),
      },
    });

    badge(summary.errors.length ? "!" : "", summary.errors.length ? "#b45309" : "#2563eb");
  } catch (e) {
    // Still schedule forward. A failure that retries every thirty minutes is
    // both louder than the sync it replaces and no more likely to succeed.
    await chrome.storage.local.set({
      nextSyncAt: globalThis.sylaNextSyncAt({
        now: new Date(),
        planFloorMinutes: minSyncMinutes ?? DEFAULT_MIN_SYNC_MINUTES,
      }),
      lastRun: {
        at: new Date().toISOString(),
        status: "failed",
        background: true,
        errors: [e.message],
      },
    });
    badge("!", "#b45309");
  }
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === CLAIM_ALARM) return claimPending();
  if (alarm.name === SYNC_ALARM) return backgroundSync();
});
