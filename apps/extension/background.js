/**
 * Service worker.
 *
 * Its only current job is finishing sign-ins the popup could not. The popup is
 * destroyed the moment focus moves to the Syla tab, so its polling loop dies
 * mid-flight. This alarm picks up any outstanding approval in the background,
 * which means the student usually finds the extension already connected instead
 * of having to click through again.
 *
 * Scheduled background course sync lands here too, once ingest is live.
 */

importScripts("config.js");

const CLAIM_ALARM = "syla-claim-pending";

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(CLAIM_ALARM, { periodInMinutes: 0.5 });
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(CLAIM_ALARM, { periodInMinutes: 0.5 });
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== CLAIM_ALARM) return;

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
      chrome.action.setBadgeText({ text: "ok" });
      chrome.action.setBadgeBackgroundColor({ color: "#2563eb" });
      return;
    }

    // 404 means not approved yet, which is the normal case. Anything else means
    // the state is spent or expired, so stop retrying it forever.
    if (res.status !== 404) await chrome.storage.local.remove("pendingState");
  } catch {
    // Syla unreachable. Try again on the next alarm.
  }
});
