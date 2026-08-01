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

importScripts("config.js", "collector.js", "sync.js");

const CLAIM_ALARM = "syla-claim-pending";
const SYNC_ALARM = "syla-background-sync";

/** How often to wake. The plan's own interval is enforced separately below. */
const SYNC_CHECK_MINUTES = 30;

/** Fallback when the server has not told us the plan's interval yet. */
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
  const { device, selectedCourses, autoSync, lastSyncAt, minSyncMinutes } =
    await chrome.storage.local.get([
      "device",
      "selectedCourses",
      "autoSync",
      "lastSyncAt",
      "minSyncMinutes",
    ]);

  if (!autoSync || !device?.token || !selectedCourses?.length) return;

  // Respect the plan's floor. Free syncs twice a day, Pro hourly; syncing more
  // often than the plan allows just burns Canvas requests and our own compute
  // for material that has not changed.
  const floor = (minSyncMinutes ?? DEFAULT_MIN_SYNC_MINUTES) * 60 * 1000;
  if (lastSyncAt && Date.now() - new Date(lastSyncAt).getTime() < floor) return;

  const origin = await grantedOrigin();
  if (!origin) {
    // The grant was revoked. Say so where it can be seen rather than retrying
    // a permission we no longer hold every thirty minutes.
    await chrome.storage.local.set({ autoSync: false });
    badge("!", "#b45309");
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
    await chrome.storage.local.set({
      lastRun: { at: new Date().toISOString(), status: "failed", background: true, errors: [e.message] },
    });
    badge("!", "#b45309");
  }
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === CLAIM_ALARM) return claimPending();
  if (alarm.name === SYNC_ALARM) return backgroundSync();
});
