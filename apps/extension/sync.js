/**
 * The sync engine.
 *
 * One implementation of read-Canvas, ingest, upload, index, used by both the
 * popup and the service worker. It emits progress events and touches no DOM,
 * because the service worker has none. Two copies of this loop would drift, and
 * the copy nobody watches is the one that breaks.
 *
 * Two ways to reach Canvas, and the difference is a permission, not a
 * preference:
 *
 *   tabId   The popup path. `activeTab` grants access to the tab the student
 *           just clicked on, and only for as long as that lasts, so the work
 *           happens inside their page.
 *   origin  The background path. Only available once the student has granted
 *           an optional host permission for their own Canvas, which lets the
 *           service worker fetch it directly with the session cookie. An alarm
 *           has no user gesture, so activeTab cannot work here: without that
 *           grant there is no unattended sync, and pretending otherwise would
 *           just fail silently at 3am.
 */

const SYLA_MAX_INDEX_PASSES = 200;

/** Read Canvas, either through the tab or directly. */
async function sylaCollectVia({ tabId, origin, selected }) {
  if (origin) {
    globalThis.__SYLA_ORIGIN = origin;
    globalThis.__SYLA_SELECTED_COURSES = selected;
    return globalThis.sylaCollect();
  }

  // Two injections share one isolated world, so the collector reads this.
  await chrome.scripting.executeScript({
    target: { tabId },
    func: (ids) => {
      globalThis.__SYLA_SELECTED_COURSES = ids;
    },
    args: [selected],
  });
  const [injected] = await chrome.scripting.executeScript({
    target: { tabId },
    files: ["collector.js"],
  });
  return injected?.result ?? null;
}

/**
 * Fetch one Canvas file and return its bytes.
 *
 * The URL captured during an earlier sync carries a short-lived verifier that
 * has almost certainly expired, so a fresh one is resolved by id first. This is
 * the whole reason a stored source_url cannot be trusted.
 */
async function sylaFetchFileBytes({ tabId, origin, canvasId, fallbackUrl }) {
  if (origin) {
    let url = fallbackUrl;
    try {
      const meta = await fetch(`${origin}/api/v1/files/${canvasId}`, {
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      if (meta.ok) {
        const json = await meta.json();
        if (json.url) url = json.url;
      }
    } catch {
      // Fall back to the stored URL and let the download report the failure.
    }
    if (!url) return { error: "no url for file" };

    try {
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) return { error: `download HTTP ${res.status}` };
      return { bytes: new Uint8Array(await res.arrayBuffer()) };
    } catch (e) {
      return { error: `download threw: ${e.message}` };
    }
  }

  const [injected] = await chrome.scripting.executeScript({
    target: { tabId },
    func: async (id, fallback) => {
      let url = fallback;
      try {
        const meta = await fetch(`${location.origin}/api/v1/files/${id}`, {
          credentials: "include",
          headers: { Accept: "application/json" },
        });
        if (meta.ok) {
          const json = await meta.json();
          if (json.url) url = json.url;
        }
      } catch {
        /* fall through to the stored url */
      }
      if (!url) return { error: "no url for file" };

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
        return { base64: btoa(binary) };
      } catch (e) {
        return { error: `encode failed: ${e.message}` };
      }
    },
    args: [canvasId, fallbackUrl],
  });

  const result = injected?.result;
  if (!result) return { error: "injection returned nothing" };
  if (result.error) return { error: result.error };

  const binary = atob(result.base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { bytes };
}

async function sylaUploadFiles({ tabId, origin, token, label, needFiles, on }) {
  let parsed = 0;
  let chunks = 0;
  let failed = 0;
  const reasons = new Map();
  const note = (why) => reasons.set(why, (reasons.get(why) ?? 0) + 1);

  for (const [i, file] of needFiles.entries()) {
    on({ type: "file", label, index: i + 1, total: needFiles.length, title: file.title });

    try {
      const download = await sylaFetchFileBytes({
        tabId,
        origin,
        canvasId: file.canvasId,
        fallbackUrl: file.sourceUrl,
      });
      if (download.error) {
        failed += 1;
        note(download.error);
        continue;
      }

      const res = await fetch(`${globalThis.SYLA_API}/api/artifacts/upload`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/octet-stream",
          "X-Syla-Artifact-Id": file.artifactId,
        },
        body: download.bytes,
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
  on({ type: "files-done", label, parsed, chunks, failed, reasons: [...reasons] });
  return { parsed, chunks, failed };
}

async function sylaIndexPending({ token, on }) {
  let embedded = 0;
  let cost = 0;

  // Bounded so a server bug cannot spin here forever.
  for (let pass = 0; pass < SYLA_MAX_INDEX_PASSES; pass++) {
    let body;
    try {
      const res = await fetch(`${globalThis.SYLA_API}/api/embed/run`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      body = await res.json();
      if (!res.ok) {
        on({ type: "index-failed", error: body.detail ?? body.error });
        return { embedded, cost, ok: false };
      }
    } catch (e) {
      on({ type: "index-failed", error: e.message });
      return { embedded, cost, ok: false };
    }

    embedded += body.embedded ?? 0;
    cost += body.costUsd ?? 0;
    on({ type: "index", embedded, remaining: body.remaining });

    if (!body.remaining) break;
    if (!body.embedded && !body.chunksCreated) break; // no forward progress
  }

  on({ type: "index-done", embedded, cost });
  return { embedded, cost, ok: true };
}

/**
 * Run a full sync.
 *
 * Returns a summary rather than throwing, because the caller is sometimes an
 * alarm with nobody watching. Every failure is reported through `on` as it
 * happens and again in the summary.
 */
async function sylaRunSync({ token, selected, tabId, origin, on = () => {} }) {
  const summary = { synced: 0, total: 0, errors: [], user: null };

  on({ type: "status", text: "Reading your courses from Canvas..." });
  const result = await sylaCollectVia({ tabId, origin, selected });

  if (!result) {
    summary.errors.push("The collector returned nothing.");
    return summary;
  }
  summary.user = result.user;
  for (const err of result.errors ?? []) summary.errors.push(err);
  if (result.selectionDebug) summary.selectionDebug = result.selectionDebug;

  const payloads = result.payloads ?? [];
  summary.total = payloads.length;
  if (!payloads.length) return summary;

  // One request per course rather than one big batch: a course that fails to
  // ingest should not take down the ones that worked, and the student sees
  // progress land course by course.
  for (const payload of payloads) {
    const label = payload.course.code || payload.course.name;
    on({ type: "status", text: `Syncing ${label}... (${summary.synced + 1} of ${payloads.length})` });

    try {
      const res = await fetch(`${globalThis.SYLA_API}/api/ingest`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
      const body = await res.json();
      on({ type: "course", label, ok: res.ok, body, payload });

      if (res.ok) {
        summary.synced += 1;
        if (body.needFiles?.length) {
          await sylaUploadFiles({ tabId, origin, token, label, needFiles: body.needFiles, on });
        }
      } else {
        summary.errors.push(`${label}: ${body.error ?? res.status}`);
      }
    } catch (e) {
      on({ type: "course", label, ok: false, body: { error: e.message }, payload });
      summary.errors.push(`${label}: ${e.message}`);
    }
  }

  const indexed = await sylaIndexPending({ token, on });
  summary.embedded = indexed.embedded;
  summary.cost = indexed.cost;

  return summary;
}

globalThis.sylaRunSync = sylaRunSync;
