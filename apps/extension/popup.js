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
};

const setStatus = (text) => {
  el.status.textContent = text;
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
    el.account.innerHTML = "";

    const email = document.createElement("span");
    email.className = "email";
    email.textContent = account.email;

    const tier = document.createElement("span");
    tier.className = account.tier === "pro" ? "tier pro" : "tier";
    tier.textContent = account.tier === "pro" ? "Pro" : "Free";

    el.account.append(email, tier);

    // Say what will actually happen on the next sync, in classes chosen, not in
    // plan capacity. An earlier version read "2 of 12 courses syncing", which
    // looks exactly like a progress bar about to touch all twelve.
    const selected = await getSelectedCourses();
    if (selected?.length) {
      setStatus(
        `Will sync ${selected.length} selected ${selected.length === 1 ? "class" : "classes"}. ` +
          "Open a Canvas tab, then sync."
      );
    } else {
      setStatus("Open a Canvas tab, then choose which classes to sync.");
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
  const note = document.createElement("div");
  note.className = "status";
  note.textContent = `Last run: ${lastRun.status}`;
  el.out.prepend(note);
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
    setStatus(
      n === 0
        ? "Nothing selected. Check at least one class."
        : `${n} of ${result.courses.length} selected. Only checked classes are synced.`
    );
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

    // Two injections share one isolated world, so the collector reads this.
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (ids) => {
        globalThis.__SYLA_SELECTED_COURSES = ids;
      },
      args: [selected],
    });

    const [injected] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["collector.js"],
    });

    const result = injected?.result;
    if (!result) {
      setStatus("The collector returned nothing. Check the page console for errors.");
      return;
    }

    for (const err of result.errors ?? []) {
      const div = document.createElement("div");
      div.className = "err";
      div.textContent = err;
      el.out.appendChild(div);
    }

    const debug = result.selectionDebug;
    if (debug && debug.matched < debug.selected.length) {
      const line = document.createElement("div");
      line.className = "err";
      line.textContent =
        `${debug.matched} of ${debug.selected.length} selected classes matched what Canvas ` +
        `returned. Open "Choose which classes to sync" and re-pick.`;
      el.out.appendChild(line);
    }

    if (!result.payloads?.length) {
      setStatus("No classes matched your selection. Re-pick your classes.");
      return;
    }

    // One request per course rather than one big batch: a course that fails to
    // ingest should not take down the ones that worked, and the student sees
    // progress land course by course.
    let synced = 0;
    for (const payload of result.payloads) {
      const label = payload.course.code || payload.course.name;
      setStatus(`Syncing ${label}... (${synced + 1} of ${result.payloads.length})`);

      try {
        const res = await fetch(`${globalThis.SYLA_API}/api/ingest`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${device.token}`,
          },
          body: JSON.stringify(payload),
        });
        const body = await res.json();
        renderSyncResult(label, res.ok, body, payload);
        if (res.ok) {
          synced += 1;
          if (body.needFiles?.length) {
            await uploadFiles(tab.id, device.token, label, body.needFiles);
          }
        }
      } catch (e) {
        renderSyncResult(label, false, { error: e.message }, payload);
      }
    }

    await indexPending();
    await saveRunLog();

    setStatus(
      `Synced ${synced} of ${result.payloads.length} course(s) as ${result.user?.name ?? "you"}.`
    );
    await render();
  } catch (e) {
    setStatus(`Failed: ${e.message}`);
  } finally {
    el.run.disabled = false;
  }
});

/**
 * Download each file inside the Canvas tab, then post the bytes to Syla.
 *
 * The download has to happen in the page context because the file sits behind
 * the student's Canvas session. Bytes cross into the popup as a plain array
 * because structured clone cannot carry an ArrayBuffer out of executeScript.
 */
async function uploadFiles(tabId, token, label, needFiles) {
  const card = document.createElement("div");
  card.className = "card";
  const title = document.createElement("div");
  title.className = "course-code";
  title.textContent = `${label}: materials`;
  const progress = document.createElement("div");
  progress.className = "course-name";
  progress.style.whiteSpace = "normal";
  card.append(title, progress);
  el.out.appendChild(card);

  let parsed = 0;
  let chunks = 0;
  let failed = 0;
  const reasons = new Map();
  const note = (why) => reasons.set(why, (reasons.get(why) ?? 0) + 1);

  for (const [i, file] of needFiles.entries()) {
    progress.textContent = `${i + 1} of ${needFiles.length}: ${file.title}`;

    try {
      const [injected] = await chrome.scripting.executeScript({
        target: { tabId },
        func: async (canvasId, fallbackUrl) => {
          // Canvas file URLs carry a short-lived `verifier` token. The URL
          // captured during an earlier sync has almost certainly expired, so
          // resolve a fresh one by id before downloading. This is the whole
          // reason a stored source_url cannot be trusted.
          let url = fallbackUrl;
          try {
            const meta = await fetch(`${location.origin}/api/v1/files/${canvasId}`, {
              credentials: "include",
              headers: { Accept: "application/json" },
            });
            if (meta.ok) {
              const json = await meta.json();
              if (json.url) url = json.url;
            }
          } catch {
            // Fall back to the stored URL and let the download report the real
            // failure rather than masking it here.
          }

          if (!url) return { error: "no download url" };

          // Every failure mode here has to name itself. Canvas may serve the
          // bytes from a different origin after a redirect, in which case this
          // throws a CORS TypeError rather than returning a status, and the two
          // need entirely different fixes.
          let buffer;
          try {
            const res = await fetch(url, { credentials: "include" });
            if (!res.ok) return { error: `download HTTP ${res.status}`, url };
            buffer = await res.arrayBuffer();
          } catch (e) {
            return { error: `download threw: ${e.message}`, url };
          }

          // Base64 rather than an array of numbers: a 2MB PDF becomes 2 million
          // array elements to structured-clone across the extension boundary,
          // which is slow enough to look like a hang.
          try {
            let binary = "";
            const view = new Uint8Array(buffer);
            const STEP = 8192; // avoids blowing the argument limit on apply()
            for (let i = 0; i < view.length; i += STEP) {
              binary += String.fromCharCode.apply(null, view.subarray(i, i + STEP));
            }
            return { base64: btoa(binary), size: view.length };
          } catch (e) {
            return { error: `encode failed: ${e.message}` };
          }
        },
        args: [file.canvasId, file.sourceUrl],
      });

      const download = injected?.result;
      if (!download || download.error) {
        failed += 1;
        note(download?.error ?? "injection returned nothing");
        continue;
      }

      const binary = atob(download.base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

      const res = await fetch(`${globalThis.SYLA_API}/api/artifacts/upload`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/octet-stream",
          "X-Syla-Artifact-Id": file.artifactId,
        },
        body: bytes,
      });

      const body = await res.json();
      if (body.status === "parsed") {
        parsed += 1;
        chunks += body.chunks ?? 0;
      } else if (body.status === "unchanged") {
        parsed += 1;
      } else {
        failed += 1;
        // "file_too_large" on its own tells a student nothing actionable. Say
        // the ceiling, since it is the plan's and they can do something about
        // it, and the server sends it precisely so we do not hardcode it here.
        if (body.error === "file_too_large") {
          note(`too large for your plan (over ${Math.round(body.limitBytes / (1024 * 1024))}MB)`);
        } else {
          note(body.status ?? body.error ?? `upload HTTP ${res.status}`);
        }
      }
    } catch (e) {
      failed += 1;
      note(e.message);
    }
  }

  // Surface why things failed. Counting failures without reasons is what made
  // the first run of this undiagnosable.
  for (const [why, count] of [...reasons].slice(0, 3)) {
    const line = document.createElement("div");
    line.className = "course-name";
    line.style.whiteSpace = "normal";
    line.textContent = `${count}x ${why}`;
    card.appendChild(line);
  }

  progress.textContent = "";
  const counts = document.createElement("div");
  counts.className = "counts";
  for (const [text, bad] of [
    [`${parsed} indexed`, false],
    [`${chunks} chunks`, false],
    ...(failed ? [[`${failed} failed`, true]] : []),
  ]) {
    const chip = document.createElement("span");
    chip.className = bad ? "chip bad" : "chip";
    chip.textContent = text;
    counts.appendChild(chip);
  }
  card.appendChild(counts);
}

/**
 * Drive indexing to completion.
 *
 * The server does a bounded slice per call so a first sync of thousands of
 * chunks cannot time out and lose work it already paid for. We loop until it
 * reports nothing left.
 */
async function indexPending() {
  const device = await getDevice();
  if (!device?.token) return;

  const card = document.createElement("div");
  card.className = "card";
  const title = document.createElement("div");
  title.className = "course-code";
  title.textContent = "Indexing";
  const progress = document.createElement("div");
  progress.className = "course-name";
  progress.style.whiteSpace = "normal";
  card.append(title, progress);
  el.out.appendChild(card);

  let embedded = 0;
  let cost = 0;
  // Bounded so a server bug cannot spin here forever.
  for (let pass = 0; pass < 200; pass++) {
    let body;
    try {
      const res = await fetch(`${globalThis.SYLA_API}/api/embed/run`, {
        method: "POST",
        headers: { Authorization: `Bearer ${device.token}` },
      });
      body = await res.json();
      if (!res.ok) {
        progress.textContent = `Indexing failed: ${body.detail ?? body.error}`;
        return;
      }
    } catch (e) {
      progress.textContent = `Indexing failed: ${e.message}`;
      return;
    }

    embedded += body.embedded ?? 0;
    cost += body.costUsd ?? 0;
    progress.textContent = `${embedded} indexed, ${body.remaining} to go...`;

    if (!body.remaining) break;
    if (!body.embedded && !body.chunksCreated) break; // no forward progress
  }

  progress.textContent = "";
  const counts = document.createElement("div");
  counts.className = "counts";
  for (const text of [`${embedded} chunks indexed`, `$${cost.toFixed(4)}`]) {
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.textContent = text;
    counts.appendChild(chip);
  }
  card.appendChild(counts);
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

render().then(resumePendingSignIn).then(restoreRunLog);
