/**
 * Popup controller.
 *
 * The extension is inert until there is a Syla account behind it. Signing in
 * opens a real Syla tab and waits for approval there, so authentication always
 * happens against a real session in a real browser window. The extension only
 * ever ends up holding a device token, never a password and never a Supabase
 * session.
 */

const el = {
  signinView: document.getElementById("signin-view"),
  mainView: document.getElementById("main-view"),
  account: document.getElementById("account"),
  footer: document.getElementById("footer"),
  status: document.getElementById("status"),
  out: document.getElementById("out"),
  signin: document.getElementById("signin"),
  signout: document.getElementById("signout"),
  run: document.getElementById("run"),
  courseCount: document.getElementById("course-count"),
  autosync: document.getElementById("autosync"),
  autosyncRow: document.getElementById("autosync-row"),
  autosyncState: document.getElementById("autosync-state"),
  panel: document.getElementById("panel"),
};

const SYLA_CHATGPT_ORIGIN = "https://chatgpt.com/*";
let canvasSourceEnabled = true;

const setStatus = (text) => {
  el.status.textContent = text;
  el.status.hidden = !text;
};

async function getDevice() {
  const { device } = await chrome.storage.local.get("device");
  return device ?? null;
}

/** Ask Syla who this token belongs to and what they are entitled to. */
async function fetchAccount(token) {
  const res = await fetch(`${globalThis.SYLA_API}/api/devices/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  return res.json();
}

async function render() {
  const device = await getDevice();

  if (!device?.token) {
    el.signinView.hidden = false;
    el.mainView.hidden = true;
    el.footer.hidden = true;
    setStatus("");
    return;
  }

  el.signinView.hidden = true;
  el.mainView.hidden = false;
  el.footer.hidden = false;

  try {
    const account = await fetchAccount(device.token);
    canvasSourceEnabled = account.sources?.canvas?.enabled !== false;
    el.account.innerHTML = "";

    const email = document.createElement("span");
    email.className = "email";
    email.textContent = account.email;

    const tier = document.createElement("span");
    tier.className = account.tier === "pro" ? "tier pro" : "tier";
    tier.textContent = account.tier === "pro" ? "Pro" : "Free";

    el.account.append(email, tier);

    // The service worker needs the plan's sync floor and cannot ask for it
    // without a token round trip on every alarm, so cache it whenever the
    // popup already has the answer.
    if (account.limits?.minSyncIntervalMinutes) {
      await chrome.storage.local.set({ minSyncMinutes: account.limits.minSyncIntervalMinutes });
    }

    // Say what will actually happen on the next sync, in classes chosen, not in
    // plan capacity. An earlier version read "2 of 12 courses syncing", which
    // looks exactly like a progress bar about to touch all twelve.
    const selected = await getSelectedCourses();
    const count = selected?.length ?? 0;
    el.courseCount.textContent = count ? `${count} selected` : "Choose";
    if (!canvasSourceEnabled) {
      el.run.disabled = true;
      setStatus("Canvas sync is paused in Connections.");
    } else if (count) {
      setStatus("");
    } else {
      setStatus("Choose at least one class.");
    }
  } catch (e) {
    if (e.status === 401) {
      // Token revoked from the dashboard. Drop it and fall back to signed out
      // rather than leaving a dead credential in place.
      await chrome.storage.local.remove("device");
      await render();
      setStatus("This browser was disconnected. Sign in again to reconnect.");
      return;
    }
    el.account.textContent = "Could not reach Syla.";
    setStatus(`Offline or Syla is down: ${e.message}`);
  }
}

// --- persistence ------------------------------------------------------------

/**
 * Chrome destroys the popup the instant it loses focus, and there is no way to
 * opt out. Two mitigations:
 *
 *   1. "Open in window" launches the same page as a detached popup window,
 *      which stays open until it is closed. Long syncs belong there.
 *   2. Whatever the last run produced is written to storage and restored on
 *      open, so a popup that dies mid-sync does not lose the record of what
 *      happened.
 *
 * Neither makes the work itself survive a closed popup. That needs the sync
 * loop moved into the service worker, which is task 29.
 */
const IN_WINDOW = new URLSearchParams(location.search).get("window") === "1";

document.getElementById("popout").addEventListener("click", async () => {
  await chrome.windows.create({
    url: chrome.runtime.getURL("popup.html?window=1"),
    type: "popup",
    width: 440,
    height: 760,
  });
  window.close();
});

if (IN_WINDOW) document.getElementById("popout").hidden = true;

async function saveRunLog() {
  await chrome.storage.local.set({
    lastRun: { html: el.out.innerHTML, status: el.status.textContent, at: Date.now() },
  });
}

async function restoreRunLog() {
  const { lastRun } = await chrome.storage.local.get("lastRun");
  if (!lastRun?.html) return;
  // Anything older than an hour is stale enough to mislead.
  if (Date.now() - lastRun.at > 3_600_000) return;
  el.out.innerHTML = lastRun.html;
}

// --- sign in ---------------------------------------------------------------

/**
 * Device-authorization flow, like signing a TV into an account.
 *
 * We open Syla in a normal tab and poll for approval rather than using
 * chrome.identity.launchWebAuthFlow, which needs an extra permission, is
 * missing in some Chrome configurations, and refuses non-https origins in
 * development. This depends on no extension-specific API at all.
 */
const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 3 * 60 * 1000;

function randomState() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Try to claim a token for a state that may or may not be approved yet.
 * Returns "pending" when the student has not approved, so callers can keep
 * waiting rather than treating it as failure.
 */
async function claimOnce(state) {
  const res = await fetch(`${globalThis.SYLA_API}/api/devices/pair`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: state, label: "Chrome" }),
  });

  if (res.ok) {
    const body = await res.json();
    await chrome.storage.local.set({
      device: { id: body.deviceId, token: body.token, connectedAt: new Date().toISOString() },
    });
    await chrome.storage.local.remove("pendingState");
    return "claimed";
  }

  if (res.status === 404) return "pending";

  const body = await res.json().catch(() => ({}));
  // Expired or already used: the state is dead, so stop reusing it.
  await chrome.storage.local.remove("pendingState");
  return body.error ?? `HTTP ${res.status}`;
}

/** Poll until approved, the popup closes, or we run out of time. */
async function pollForApproval(state) {
  const deadline = Date.now() + POLL_TIMEOUT_MS;

  while (Date.now() < deadline) {
    let outcome;
    try {
      outcome = await claimOnce(state);
    } catch {
      outcome = "pending"; // Syla briefly unreachable; keep waiting
    }

    if (outcome === "claimed") {
      await render();
      return true;
    }
    if (outcome !== "pending") {
      setStatus(`Sign-in failed: ${outcome}`);
      el.signin.disabled = false;
      return false;
    }

    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }

  el.signin.disabled = false;
  setStatus("Still waiting. Approve in the Syla tab, then click the Syla icon again.");
  return false;
}

el.signin.addEventListener("click", async () => {
  el.signin.disabled = true;

  // Reuse an outstanding state rather than minting a new one. Generating a
  // fresh state here was the bug that caused the sign-in loop: the student
  // approved state A, reopened the popup, clicked sign in, and the extension
  // began waiting on state B while A sat approved and unclaimed forever.
  const { pendingState } = await chrome.storage.local.get("pendingState");
  const state = pendingState ?? randomState();
  await chrome.storage.local.set({ pendingState: state });

  if (!pendingState) {
    try {
      await chrome.tabs.create({ url: `${globalThis.SYLA_API}/authorize?state=${state}` });
    } catch (e) {
      setStatus(`Could not open Syla: ${e.message}`);
      el.signin.disabled = false;
      return;
    }
  }

  setStatus("Waiting for you to approve in the Syla tab...");
  await pollForApproval(state);
});

/**
 * Resume on popup open. The popup is destroyed when focus moves to the Syla
 * tab, so this is the path that actually completes most sign-ins: the student
 * approves, clicks the icon again, and the outstanding state is claimed here.
 */
async function resumePendingSignIn() {
  const { pendingState, device } = await chrome.storage.local.get(["pendingState", "device"]);
  if (!pendingState || device?.token) return;

  el.signin.disabled = true;
  setStatus("Finishing sign-in...");
  await pollForApproval(pendingState);
}

// --- code fallback ---------------------------------------------------------

const codeEl = {
  show: document.getElementById("show-code"),
  view: document.getElementById("code-view"),
  input: document.getElementById("code"),
  pair: document.getElementById("pair"),
};

codeEl.show.addEventListener("click", () => {
  codeEl.view.hidden = !codeEl.view.hidden;
  if (!codeEl.view.hidden) {
    codeEl.input.focus();
    setStatus("Open Syla, click Connect a class, and enter the code shown there.");
  }
});

codeEl.input.addEventListener("input", () => {
  const raw = codeEl.input.value.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 8);
  codeEl.input.value = raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
});

codeEl.pair.addEventListener("click", async () => {
  const code = codeEl.input.value.trim();
  if (code.replace(/-/g, "").length !== 8) {
    setStatus("That code looks incomplete. It should be eight characters.");
    return;
  }

  codeEl.pair.disabled = true;
  setStatus("Pairing...");

  try {
    const res = await fetch(`${globalThis.SYLA_API}/api/devices/pair`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, label: "Chrome" }),
    });
    const body = await res.json();

    if (!res.ok) {
      const messages = {
        invalid_code: "That code is not valid. Check Syla and try again.",
        code_already_used: "That code was already used. Generate a new one.",
        code_expired: "That code expired. Generate a new one.",
      };
      setStatus(messages[body.error] ?? `Pairing failed (${body.error ?? res.status}).`);
      return;
    }

    await chrome.storage.local.set({
      device: { id: body.deviceId, token: body.token, connectedAt: new Date().toISOString() },
    });
    codeEl.input.value = "";
    await render();
  } catch (e) {
    setStatus(`Could not reach Syla: ${e.message}`);
  } finally {
    codeEl.pair.disabled = false;
  }
});

el.signout.addEventListener("click", async () => {
  el.signout.disabled = true;
  const { device } = await chrome.storage.local.get("device");

  // Revoke server-side first. Clearing local storage alone only hid the token
  // from this popup and left its hash valid in the database forever, so a
  // student signing out on a shared or stolen laptop was still connected. The
  // privacy policy promises otherwise, and so does the word "sign out".
  let revoked = false;
  if (device?.token) {
    try {
      const res = await fetch(`${globalThis.SYLA_API}/api/devices/me`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${device.token}` },
      });
      // 401 means the token is already dead, which is the desired end state.
      revoked = res.ok || res.status === 401;
    } catch {
      revoked = false;
    }
  } else {
    revoked = true;
  }

  // Local state is cleared either way. Refusing to sign out because the network
  // is down would leave the token sitting in this browser, which is worse.
  await chrome.storage.local.remove("device");
  el.out.innerHTML = "";
  await render();
  el.signout.disabled = false;
  setStatus(
    revoked
      ? "Signed out. This browser no longer syncs to Syla."
      : "Signed out on this device, but Syla could not be reached to revoke it. " +
          "Disconnect it from Connections on the Syla site."
  );
});

// --- course picker ----------------------------------------------------------

const pick = {
  view: document.getElementById("picker-view"),
  list: document.getElementById("course-list"),
  open: document.getElementById("pick"),
  save: document.getElementById("save-courses"),
  cancel: document.getElementById("cancel-pick"),
  count: document.getElementById("picker-count"),
};

async function getSelectedCourses() {
  const { selectedCourses } = await chrome.storage.local.get("selectedCourses");
  return Array.isArray(selectedCourses) ? selectedCourses : null;
}

function showPicker(show) {
  pick.view.hidden = !show;
  el.mainView.hidden = show;
}

/** Read the course list from the active Canvas tab and render checkboxes. */
async function openPicker() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url?.startsWith("http")) {
    setStatus("Open a Canvas tab first.");
    return;
  }

  setStatus("Finding your classes...");
  let result;
  try {
    const [injected] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["courses.js"],
    });
    result = injected?.result;
  } catch (e) {
    setStatus(`Could not read Canvas: ${e.message}`);
    return;
  }

  if (!result || result.errors?.length) {
    setStatus(result?.errors?.[0] ?? "Could not read your courses.");
    return;
  }
  if (!result.courses.length) {
    setStatus("No active courses found on this Canvas.");
    return;
  }

  const previous = (await getSelectedCourses()) ?? [];
  pick.list.innerHTML = "";

  // Default to the most recent term, by term rank rather than by end date.
  // End dates are the obvious signal and the wrong one: between terms every
  // course a student has is "ended", so that rule silently unchecks everything
  // and the sync appears to do nothing. Term ids are always present and always
  // increase, so the newest term is well defined year-round.
  const newestTerm = Math.max(...result.courses.map((c) => c.termId ?? 0));

  for (const course of result.courses) {
    const label = document.createElement("label");
    label.className = "course-opt";

    const box = document.createElement("input");
    box.type = "checkbox";
    box.value = course.id;
    // A student with four years of history should not have to uncheck twenty
    // classes to reach the three that matter, but nor should they find nothing
    // checked at all.
    box.checked = previous.length
      ? previous.includes(course.id)
      : (course.termId ?? 0) === newestTerm;

    const meta = document.createElement("div");
    meta.className = "meta";

    const code = document.createElement("div");
    code.className = "c-code";
    code.textContent = course.code || course.name || `Course ${course.id}`;
    if (course.ended) {
      const chip = document.createElement("span");
      chip.className = "ended";
      chip.textContent = "ended";
      code.appendChild(chip);
    }

    const sub = document.createElement("div");
    sub.className = "c-sub";
    sub.textContent = [course.term, course.professor].filter(Boolean).join(" · ") || course.name;

    meta.append(code, sub);
    label.append(box, meta);
    pick.list.appendChild(label);
  }

  // Live count, so unchecking everything is visibly a choice rather than a
  // state the student discovers later when nothing syncs.
  const updateCount = () => {
    const n = pick.list.querySelectorAll("input:checked").length;
    pick.count.textContent = `(${n}/${result.courses.length})`;
    pick.save.disabled = n === 0;
    pick.save.textContent = n === 1 ? "Sync 1 class" : `Sync ${n} classes`;
    setStatus("");
  };
  pick.list.addEventListener("change", updateCount);
  updateCount();
  showPicker(true);
}

// Reading the course list injects a script and waits on Canvas, which is long
// enough to feel broken. The status line alone sits at the bottom of the popup
// and is easy to miss, so the button says what it is doing and stops accepting
// clicks while it does it.
pick.open.addEventListener("click", async () => {
  const label = pick.open.textContent;
  pick.open.disabled = true;
  pick.open.textContent = "Finding your classes...";
  try {
    await openPicker();
  } finally {
    pick.open.disabled = false;
    pick.open.textContent = label;
  }
});

pick.cancel.addEventListener("click", async () => {
  showPicker(false);
  await render();
});

pick.save.addEventListener("click", async () => {
  const chosen = [...pick.list.querySelectorAll("input:checked")].map((b) => b.value);
  if (!chosen.length) {
    setStatus("Pick at least one class.");
    return;
  }
  await chrome.storage.local.set({ selectedCourses: chosen });
  showPicker(false);
  await render();
  el.run.click();
});

// --- sync -------------------------------------------------------------------

el.run.addEventListener("click", async () => {
  const device = await getDevice();
  if (!device?.token) {
    setStatus("Sign in to Syla first.");
    return;
  }

  el.run.disabled = true;
  // The ring, not just a status line: the button the student pressed is where
  // their eyes are, and it has to visibly be doing something.
  el.run.innerHTML = '<span class="spinner"></span>Syncing...';
  el.out.innerHTML = "";
  setStatus("Reading your courses from Canvas...");

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url?.startsWith("http")) {
      setStatus("Open a Canvas tab first, then sync.");
      return;
    }

    // First sync with no selection: ask before reading anything. Canvas keeps
    // concluded courses active forever, so "sync everything" would pull years
    // of history the student never asked for.
    const selected = await getSelectedCourses();
    if (!selected?.length) {
      el.run.disabled = false;
      await openPicker();
      return;
    }

    // Remember which Canvas this is, so the auto-sync toggle knows which single
    // origin to ask permission for.
    try {
      await chrome.storage.local.set({ canvasOrigin: new URL(tab.url).origin });
    } catch {
      /* not a URL we can parse; the toggle will ask again later */
    }

    // The engine is shared with the service worker. Everything below is
    // rendering: one implementation of the sync itself, two ways of showing it.
    const summary = await globalThis.sylaRunSync({
      // Somebody is watching this happen. Never subject to the cadence floor.
      trigger: "manual",
      token: device.token,
      selected,
      tabId: tab.id,
      on: (e) => renderSyncEvent(e),
    });

    for (const err of summary.errors ?? []) {
      const div = document.createElement("div");
      div.className = "err";
      div.textContent = err;
      el.out.appendChild(div);
    }

    const debug = summary.selectionDebug;
    if (debug && debug.matched < debug.selected.length) {
      const line = document.createElement("div");
      line.className = "err";
      line.textContent =
        `${debug.matched} of ${debug.selected.length} selected classes matched what Canvas ` +
        `returned. Open "Choose which classes to sync" and re-pick.`;
      el.out.appendChild(line);
    }

    if (!summary.total) {
      setStatus("No classes matched your selection. Re-pick your classes.");
      return;
    }

    await chrome.storage.local.set({ lastSyncAt: new Date().toISOString() });
    await saveRunLog(summary);

    await render();
    setStatus(
      summary.synced === summary.total
        ? `Synced ${summary.synced} ${summary.synced === 1 ? "class" : "classes"}.`
        : `Synced ${summary.synced} of ${summary.total} classes.`
    );
  } catch (e) {
    setStatus(`Failed: ${e.message}`);
  } finally {
    el.run.disabled = !canvasSourceEnabled;
    el.run.textContent = "Sync now";
  }
});


/**
 * Drive indexing to completion.
 *
 * The server does a bounded slice per call so a first sync of thousands of
 * chunks cannot time out and lose work it already paid for. We loop until it
 * reports nothing left.
 */

/**
 * Turn engine events into DOM.
 *
 * All the rendering that used to be tangled through uploadFiles and
 * indexPending lives here, so the sync itself can run in the service worker
 * where there is no document. One card per course, one for files, one for
 * indexing, each updated in place as events arrive.
 */
const syncCards = new Map();

function syncCard(key, titleText) {
  let entry = syncCards.get(key);
  if (entry) return entry;

  const card = document.createElement("div");
  card.className = "card";
  const title = document.createElement("div");
  title.className = "course-code";
  title.textContent = titleText;
  const progress = document.createElement("div");
  progress.className = "course-name";
  progress.style.whiteSpace = "normal";
  card.append(title, progress);
  el.out.appendChild(card);

  entry = { card, progress };
  syncCards.set(key, entry);
  return entry;
}

function chipRow(card, chips) {
  const counts = document.createElement("div");
  counts.className = "counts";
  for (const [text, bad] of chips) {
    const chip = document.createElement("span");
    chip.className = bad ? "chip bad" : "chip";
    chip.textContent = text;
    counts.appendChild(chip);
  }
  card.appendChild(counts);
}

function renderSyncEvent(e) {
  switch (e.type) {
    case "status":
      setStatus(e.text);
      break;

    case "course":
      renderSyncResult(e.label, e.ok, e.body, e.payload);
      break;

    case "file": {
      const { progress } = syncCard(`files:${e.label}`, `${e.label}: materials`);
      progress.textContent = `${e.index} of ${e.total}: ${e.title}`;
      break;
    }

    case "files-done": {
      const { card, progress } = syncCard(`files:${e.label}`, `${e.label}: materials`);
      progress.textContent = "";
      // Surface why things failed. Counting failures without reasons is what
      // made the first run of this undiagnosable.
      for (const [why, count] of e.reasons.slice(0, 3)) {
        const line = document.createElement("div");
        line.className = "course-name";
        line.style.whiteSpace = "normal";
        line.textContent = `${count}x ${why}`;
        card.appendChild(line);
      }
      chipRow(card, [
        [`${e.parsed} indexed`, false],
        [`${e.chunks} chunks`, false],
        ...(e.failed ? [[`${e.failed} failed`, true]] : []),
      ]);
      break;
    }

    case "index": {
      const { progress } = syncCard("index", "Indexing");
      progress.textContent = `${e.embedded} indexed, ${e.remaining} to go...`;
      break;
    }

    case "index-failed": {
      const { progress } = syncCard("index", "Indexing");
      progress.textContent = `Indexing failed: ${e.error}`;
      break;
    }

    case "index-done": {
      const { card, progress } = syncCard("index", "Indexing");
      progress.textContent = "";
      chipRow(card, [
        [`${e.embedded} chunks indexed`, false],
        [`$${e.cost.toFixed(4)}`, false],
      ]);
      break;
    }
  }
}

function renderSyncResult(label, ok, body, payload) {
  const card = document.createElement("div");
  card.className = "card";

  const title = document.createElement("div");
  title.className = "course-code";
  title.textContent = label;
  card.appendChild(title);

  const counts = document.createElement("div");
  counts.className = "counts";

  if (ok) {
    for (const [key, value] of Object.entries(body.counts ?? {})) {
      const chip = document.createElement("span");
      chip.className = "chip";
      chip.textContent = `${key}: ${value}`;
      counts.appendChild(chip);
    }
    if (body.changesDetected > 0) {
      const chip = document.createElement("span");
      chip.className = "chip";
      chip.textContent = `${body.changesDetected} changed`;
      counts.appendChild(chip);
    }
  } else {
    const chip = document.createElement("span");
    chip.className = "chip bad";
    chip.textContent =
      body.error === "course_limit_reached"
        ? `plan limit: ${body.limit} courses`
        : `failed: ${body.error ?? "unknown"}`;
    counts.appendChild(chip);
  }

  card.appendChild(counts);

  // The server echoes the payload's warnings back and appends its own, so
  // rendering both sources duplicates every collector warning.
  const warnings = body.warnings?.length ? body.warnings : (payload.warnings ?? []);
  for (const warning of warnings.slice(0, 4)) {
    const note = document.createElement("div");
    note.className = "course-name";
    note.style.whiteSpace = "normal";
    note.textContent = warning;
    card.appendChild(note);
  }

  el.out.appendChild(card);
}


// --- background sync --------------------------------------------------------

/**
 * Opt in to unattended sync.
 *
 * This is the only place the host permission can be requested, because Chrome
 * grants optional permissions from a user gesture and nowhere else. It asks for
 * exactly one origin, the Canvas the student actually uses, which is why the
 * install itself never asks for a Canvas domain at all.
 *
 * Without the grant, `activeTab` is all the extension has, and activeTab needs
 * a click. An alarm has no click, so there would be no sync and no error
 * anyone would ever see.
 */
async function renderAutoSync() {
  const { canvasOrigin, autoSync } = await chrome.storage.local.get(["canvasOrigin", "autoSync"]);

  if (!canvasSourceEnabled) {
    el.autosync.checked = false;
    el.autosync.disabled = true;
    el.autosyncState.textContent = "Paused";
    el.autosyncRow.title = "Canvas sync is paused in Connections";
    return;
  }

  if (!canvasOrigin) {
    el.autosync.checked = false;
    el.autosync.disabled = true;
    el.autosyncState.textContent = "Sync first";
    el.autosyncRow.title = "Sync once before enabling automatic sync";
    return;
  }

  // Ask Chrome, not storage: a permission can be revoked from Chrome's own
  // settings without telling the extension.
  const granted = await chrome.permissions.contains({ origins: [`${canvasOrigin}/*`] });
  el.autosync.disabled = false;
  el.autosync.checked = Boolean(autoSync && granted);
  el.autosyncRow.title = new URL(canvasOrigin).hostname;

  /*
   * Say what the schedule is actually doing. Ten days of failed background
   * syncs were invisible because the toggle just sat there looking on; the
   * word next to it now carries the last outcome or the next appointment, so
   * a broken schedule looks broken from the popup.
   */
  if (autoSync && granted) {
    const { lastRun, nextSyncAt } = await chrome.storage.local.get(["lastRun", "nextSyncAt"]);
    if (lastRun?.background && lastRun.status === "failed") {
      el.autosyncState.textContent = "Last attempt failed";
    } else if (nextSyncAt) {
      const at = new Date(nextSyncAt);
      const sameDay = at.toDateString() === new Date().toDateString();
      el.autosyncState.textContent =
        "Next " +
        (sameDay ? "" : "~") +
        at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    } else {
      el.autosyncState.textContent = "Waiting for first run";
    }
  } else {
    el.autosyncState.textContent = "";
  }
}

/**
 * The in-page panel on ChatGPT.
 *
 * Requested here rather than declared in the manifest. A declared content
 * script is an install-time host permission, so every student would be asked
 * to let Syla read and change their data on ChatGPT before they knew what the
 * panel was. Asking at the moment they turn it on is both narrower and easier
 * to say yes to.
 */
async function renderPanelToggle() {
  const granted = await chrome.permissions.contains({ origins: [SYLA_CHATGPT_ORIGIN] });
  const { panelEnabled } = await chrome.storage.local.get("panelEnabled");
  const on = granted && panelEnabled !== false;

  el.panel.checked = on;
}

el.panel.addEventListener("change", async () => {
  if (el.panel.checked) {
    // Two separate things: Chrome's permission, and whether the student wants
    // it shown. Turning it off inside ChatGPT clears the second and keeps the
    // first, so coming back here does not trigger another permission prompt.
    let granted = await chrome.permissions.contains({ origins: [SYLA_CHATGPT_ORIGIN] });
    if (!granted) {
      try {
        granted = await chrome.permissions.request({ origins: [SYLA_CHATGPT_ORIGIN] });
      } catch (e) {
        setStatus(`Could not request permission: ${e.message}`);
      }
    }
    await chrome.storage.local.set({ panelEnabled: granted });
    if (!granted) setStatus("The Syla pill needs permission to appear on ChatGPT.");
  } else {
    await chrome.storage.local.set({ panelEnabled: false });
    // Hand it back rather than keeping access to a site we have stopped using.
    try {
      await chrome.permissions.remove({ origins: [SYLA_CHATGPT_ORIGIN] });
    } catch {
      /* already gone */
    }
  }
  await renderPanelToggle();
});

el.autosync.addEventListener("change", async () => {
  const { canvasOrigin } = await chrome.storage.local.get("canvasOrigin");
  if (!canvasOrigin) return;
  const pattern = `${canvasOrigin}/*`;

  if (el.autosync.checked) {
    let granted = false;
    try {
      granted = await chrome.permissions.request({ origins: [pattern] });
    } catch (e) {
      setStatus(`Could not request permission: ${e.message}`);
    }
    await chrome.storage.local.set({ autoSync: granted });
    if (!granted) setStatus("Background sync needs permission to read your Canvas.");
    else {
      setStatus("Keeping your classes up to date. Checking now...");
      chrome.runtime.sendMessage({ type: "syla:syncNow" }, () => void chrome.runtime.lastError);
    }
  } else {
    await chrome.storage.local.set({ autoSync: false });
    // Hand the permission back rather than keeping access we have stopped
    // using. Turning the feature off should shrink what the extension can see.
    try {
      await chrome.permissions.remove({ origins: [pattern] });
    } catch {
      /* already gone */
    }
  }

  await renderAutoSync();
});

render()
  .then(resumePendingSignIn)
  .then(restoreRunLog)
  .then(renderAutoSync)
  .then(renderPanelToggle);
