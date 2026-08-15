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

// pdf.js (both halves, same context: its documented no-worker setup) must be
// loaded before pages.js, and everything before sync.js. importScripts only
// works during worker startup in MV3, so lazy-loading is not an option; the
// ~1.5MB parse per wake is the cost of rendering pages at all.
importScripts(
  "config.js",
  "schedule.js",
  "collector.js",
  "vendor/pdf.min.js",
  "vendor/pdf.worker.min.js",
  "pages.js",
  "sync.js"
);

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
  // A short first delay rather than waiting a full period. Without it, a
  // freshly installed or freshly restarted extension does nothing at all for
  // thirty minutes and reports no reason, which is indistinguishable from being
  // broken and is exactly how the background schedule went a week without
  // anyone noticing it had never run.
  chrome.alarms.create(SYNC_ALARM, {
    delayInMinutes: 0.5,
    periodInMinutes: SYNC_CHECK_MINUTES,
  });
}

chrome.runtime.onInstalled.addListener(() => {
  scheduleAlarms();
  void syncPanelRegistration();
});
chrome.runtime.onStartup.addListener(() => {
  scheduleAlarms();
  void syncPanelRegistration();
  // A laptop opened after a weekend has changes waiting from syncs that ran
  // before it slept, and nothing else would put them back on the icon.
  void refreshChangeBadge();
});

function badge(text, color = "#5b5bd6") {
  chrome.action.setBadgeText({ text });
  if (text) chrome.action.setBadgeBackgroundColor({ color });
}

/**
 * Show how many changes are waiting, on the toolbar icon.
 *
 * This is the whole of the proactive surface, and it is deliberately the
 * quietest one available. A desktop notification would need the `notifications`
 * permission, which appears at install as "Display notifications" and is a
 * strange thing to grant a tool that reads coursework. A badge needs no
 * permission at all, survives the service worker being killed, and is already
 * where a student looks when they wonder whether Syla is doing anything.
 *
 * The server decides what counts. It applies a higher salience bar than the
 * dashboard and subtracts anything already acknowledged, so this only ever
 * renders a number the student has not seen.
 */
async function refreshChangeBadge() {
  const { device } = await chrome.storage.local.get("device");
  if (!device?.token) return;
  try {
    const res = await fetch(`${globalThis.SYLA_API}/api/devices/panel`, {
      headers: { Authorization: `Bearer ${device.token}` },
    });
    if (!res.ok) return;
    const state = await res.json();
    const n = Number(state.unseenChanges ?? 0);
    // Amber rather than brand navy: this is asking for attention, and the navy
    // badge already means "syncing". Two meanings on one colour is no meaning.
    badge(n > 0 ? (n > 9 ? "9+" : String(n)) : "", "#b45309");
  } catch {
    // A badge that fails to update is not worth surfacing an error for.
  }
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

/**
 * Tell Syla why this browser did or did not sync.
 *
 * Kept locally so the popup can explain itself offline, and sent onward so the
 * operations page can see it. That second half is the point: a student whose
 * auto-sync is off is a student for whom the proactive product does not exist,
 * and until now they looked exactly like a student it was working for.
 *
 * Only sent when the reason changes or a day has passed, so a browser that
 * wakes every thirty minutes and correctly declines does not write to the
 * server forty-eight times a day to say nothing new.
 */
async function reportSyncState(state) {
  const stamped = { ...state, at: new Date().toISOString() };
  const { device, lastSyncState } = await chrome.storage.local.get(["device", "lastSyncState"]);
  await chrome.storage.local.set({ lastSyncState: stamped });

  if (!device?.token) return;

  const changed = lastSyncState?.reason !== state.reason;
  const stale =
    !lastSyncState?.at || Date.now() - Date.parse(lastSyncState.at) > 24 * 60 * 60 * 1000;
  if (!changed && !stale) return;

  try {
    await fetch(`${globalThis.SYLA_API}/api/devices/me`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${device.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ syncState: stamped }),
    });
  } catch {
    // Reporting why a sync did not happen must never be the reason one does not.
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

/** Account-wide source state, checked on every alarm so all browsers agree. */
async function canvasSourceEnabled(token) {
  if (!token) return true;
  try {
    const res = await fetch(`${globalThis.SYLA_API}/api/devices/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      await chrome.storage.local.remove("device");
      return false;
    }
    if (!res.ok) return true;
    const account = await res.json();
    return account.sources?.canvas?.enabled !== false;
  } catch {
    // Ingest checks the same state. A failed status read should not create a
    // second failure mode when the network is merely intermittent.
    return true;
  }
}

async function backgroundSync({ force = false } = {}) {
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
  const sourceEnabled = await canvasSourceEnabled(device?.token);
  // The source check may discover that this device was revoked and clear it
  // from storage. Re-read before deciding or running so this alarm does not
  // make one final request with a stale in-memory token.
  const { device: liveDevice } = await chrome.storage.local.get("device");

  const decision = globalThis.sylaSyncDecision({
    now: new Date(),
    // A student who just switched this on is asking for a sync, so the schedule
    // does not get to say "not due yet". Everything else still applies: no
    // token, no courses, or no permission still refuses, because those are
    // reasons it cannot run rather than reasons to wait.
    nextSyncAt: force ? null : nextSyncAt,
    enabled: Boolean(autoSync),
    sourceEnabled,
    hasToken: Boolean(liveDevice?.token),
    hasCourses: Boolean(selectedCourses?.length),
    hasPermission: Boolean(origin),
  });

  // Recorded before anything is acted on. The scheduler returns a reason
  // precisely so a job that declines to run is distinguishable from one that is
  // broken, and throwing it away made those two states identical: five syncs in
  // three days, all manual, and no way to tell whether the schedule was off,
  // blocked, or simply not due.
  await reportSyncState({
    reason: decision.reason,
    autoSync: Boolean(autoSync),
    sourceEnabled,
    nextSyncAt: nextSyncAt ?? null,
    hasPermission: Boolean(origin),
    hasCourses: Boolean(selectedCourses?.length),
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

  badge("...", "#5b5bd6");
  try {
    const summary = await globalThis.sylaRunSync({
      // The alarm, so the plan's cadence floor applies.
      trigger: "scheduled",
      token: liveDevice.token,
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

    // A sync problem outranks a change count: the student needs to know Syla is
    // broken before they need to know a deadline moved, because a broken Syla
    // means the deadline it is reporting may already be stale.
    if (summary.errors.length) badge("!", "#b45309");
    else await refreshChangeBadge();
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

// --- the in-page panel ------------------------------------------------------

/**
 * Serve the panel that runs on chatgpt.com.
 *
 * The content script shares a page with an application we do not control, so
 * the device token never goes there. It asks; this answers.
 */
async function panelState() {
  const { device, panelEnabled } = await chrome.storage.local.get(["device", "panelEnabled"]);
  if (!device?.token) return { signedIn: false };

  // Turning the pill off is a setting that survives tabs and restarts, so it is
  // answered here rather than in the page: a content script's memory dies with
  // the tab, and the student expects "off" to mean off everywhere.
  if (panelEnabled === false) return { signedIn: true, enabled: false };

  try {
    const res = await fetch(`${globalThis.SYLA_API}/api/devices/panel`, {
      headers: { Authorization: `Bearer ${device.token}` },
    });
    if (res.status === 401) {
      // Revoked from the dashboard. Drop the dead credential rather than
      // leaving the panel retrying it every two minutes.
      await chrome.storage.local.remove("device");
      return { signedIn: false };
    }
    if (!res.ok) return { signedIn: false };
    return { ...(await res.json()), enabled: true };
  } catch {
    return { signedIn: false };
  }
}

/**
 * Apply a panel change: active class, active assignment, or preferences.
 *
 * One passthrough rather than one function per field, because the panel sends
 * partial updates and the endpoint applies only what is present.
 */
async function updatePanel(body) {
  const { device } = await chrome.storage.local.get("device");
  if (!device?.token) return { ok: false };
  try {
    const res = await fetch(`${globalThis.SYLA_API}/api/devices/panel`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${device.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
    return { ok: res.ok };
  } catch {
    return { ok: false };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  // Turning background sync on should do something now, not in half an hour.
  // The student has just told Syla to start watching their classes, and a
  // half-hour of silence is the wrong first answer to that.
  if (message?.type === "syla:syncNow") {
    backgroundSync({ force: true }).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (message?.type === "syla:seenChanges") {
    // Clear the badge immediately rather than waiting for the round trip. The
    // student has just read them; leaving the number up while the server agrees
    // reads as the dismissal not working.
    badge("");
    updatePanel({ seenChanges: true }).then(sendResponse);
    return true;
  }
  if (message?.type === "syla:panelState") {
    panelState().then(sendResponse);
    return true; // keeps the port open for the async reply
  }
  if (message?.type === "syla:updatePanel") {
    updatePanel(message.body).then(sendResponse);
    return true;
  }
  // Older panel builds still in a tab that has not been reloaded.
  if (message?.type === "syla:setActiveCourse") {
    updatePanel({ courseId: message.courseId ?? null }).then(sendResponse);
    return true;
  }
  if (message?.type === "syla:setPanelEnabled") {
    // The host permission is deliberately left in place. Coming back should be
    // one click in the popup, not another Chrome permission prompt.
    chrome.storage.local
      .set({ panelEnabled: message.enabled !== false })
      .then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});

const PANEL_SCRIPT_ID = "syla-chatgpt-panel";
const PANEL_ORIGIN = "https://chatgpt.com/*";

/**
 * Register the panel's content script, but only once the student has granted
 * chatgpt.com.
 *
 * Declaring it in the manifest would make it an install-time host permission,
 * so every student would be asked to let Syla read and change their data on
 * ChatGPT before they had any idea what the panel was. Registering at runtime
 * keeps the install narrow and the request tied to the moment they turn the
 * feature on.
 */
async function syncPanelRegistration() {
  const granted = await chrome.permissions.contains({ origins: [PANEL_ORIGIN] });

  // Tell Syla whether the pill is actually running. Only the extension can see
  // this: it depends on a Chrome host permission the web app has no way to
  // query. Without the report, Connections has to guess, and a settings page
  // that guesses about a toggle is worse than one that admits it does not know.
  void updatePanel({ prefs: { pillEnabled: granted ? "on" : "off" } });

  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [PANEL_SCRIPT_ID] })
    .catch(() => []);

  if (!granted) {
    if (existing.length) {
      await chrome.scripting.unregisterContentScripts({ ids: [PANEL_SCRIPT_ID] }).catch(() => {});
    }
    return;
  }
  if (existing.length) return;

  await chrome.scripting
    .registerContentScripts([
      {
        id: PANEL_SCRIPT_ID,
        matches: [PANEL_ORIGIN],
        js: ["panel.js"],
        runAt: "document_idle",
      },
    ])
    .catch(() => {});
}

/**
 * Inject into tabs that are already open.
 *
 * A registered content script only runs on navigation, so a student who grants
 * the permission while sitting on ChatGPT would see nothing until they
 * reloaded, which reads as the feature not working.
 */
async function injectPanelIntoOpenTabs() {
  const granted = await chrome.permissions.contains({ origins: [PANEL_ORIGIN] });
  if (!granted) return;
  const tabs = await chrome.tabs.query({ url: PANEL_ORIGIN });
  for (const tab of tabs) {
    if (!tab.id) continue;
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["panel.js"] });
    } catch {
      // Tab closed or still loading. It gets the panel on navigation.
    }
  }
}

chrome.permissions.onAdded.addListener(async (p) => {
  if (!(p.origins ?? []).some((o) => o.includes("chatgpt.com"))) return;
  await syncPanelRegistration();
  await injectPanelIntoOpenTabs();
});

chrome.permissions.onRemoved.addListener(async (p) => {
  if ((p.origins ?? []).some((o) => o.includes("chatgpt.com"))) await syncPanelRegistration();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === CLAIM_ALARM) return claimPending();
  if (alarm.name === SYNC_ALARM) return backgroundSync();
});

/*
 * Sync when the student opens Canvas, not only when an alarm fires.
 *
 * The alarm is a clock; this is an event, and events are what MV3 is built
 * from. A student opening Canvas is the single best moment to sync: their
 * session is fresh by construction (an expired session is the one failure a
 * clock can never fix, and it just fixed itself), the machine is awake, and
 * the data they are about to look at is the data most worth having current.
 * It also backstops every way an alarm can be missed: a laptop that sleeps
 * through the window, a worker that lost its schedule, a Chrome that only
 * runs for twenty minutes a day.
 *
 * Bounded by the same scheduler as the alarm path, so a student who lives in
 * Canvas does not sync on every page view: the decision still says "not due
 * yet" until it is due, and a five-minute local debounce keeps rapid
 * navigation from even asking.
 */
const VISIT_DEBOUNCE_MS = 5 * 60 * 1000;

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete") return;
  // tab.url is only populated for origins we hold a host permission for,
  // which is exactly the granted Canvas origin and nothing else.
  const url = tab?.url;
  if (!url) return;
  const { canvasOrigin, autoSync, lastVisitCheckAt } = await chrome.storage.local.get([
    "canvasOrigin",
    "autoSync",
    "lastVisitCheckAt",
  ]);
  if (!autoSync || !canvasOrigin || !url.startsWith(canvasOrigin)) return;
  if (lastVisitCheckAt && Date.now() - lastVisitCheckAt < VISIT_DEBOUNCE_MS) return;
  await chrome.storage.local.set({ lastVisitCheckAt: Date.now() });
  // Not forced: the schedule still decides. The visit is a wake-up, not an
  // override, so the plan's cadence floor and quiet hours keep their say.
  await backgroundSync();
});

/*
 * Self-heal the schedule on every worker wake.
 *
 * onInstalled and onStartup are the documented places to create alarms, and
 * they are not sufficient: an alarm can be absent after an extension update,
 * a crashed worker, or a cleared profile, and a worker that wakes for any
 * other reason (a message, a permission change) would otherwise run happily
 * with no schedule at all, forever, reporting nothing. Ten days of silence
 * taught us what that looks like. get() is free; the recreate is idempotent.
 */
chrome.alarms.get(SYNC_ALARM).then((alarm) => {
  if (!alarm) scheduleAlarms();
});
