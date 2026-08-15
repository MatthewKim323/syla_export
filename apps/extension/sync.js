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

/**
 * Read a response without assuming it is JSON.
 *
 * A platform-level rejection is not our JSON error. Vercel answers an oversized
 * request with the plaintext "Request Entity Too Large", and calling .json() on
 * it threw `Unexpected token 'R'`, which is what a student actually saw instead
 * of being told their file was too big. Anything that fails to parse is
 * reported with its status and the first line of whatever did arrive.
 */
async function sylaReadResponse(res) {
  const text = await res.text().catch(() => "");
  try {
    return { ok: res.ok, status: res.status, body: JSON.parse(text) };
  } catch {
    return {
      ok: res.ok,
      status: res.status,
      body: null,
      raw: text.slice(0, 120).replace(/\s+/g, " ").trim(),
    };
  }
}

const SYLA_MB = 1024 * 1024;

/** sha256 of the bytes, hex, computed in the browser so unchanged files never upload. */
async function sylaHash(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Send one file to Syla.
 *
 * Bytes go straight to storage rather than through the API. A serverless
 * function caps request bodies at 4.5MB, which silently killed every lecture
 * PDF above that while the plan advertised far more.
 */
async function sylaSendFile({ token, artifactId, bytes }) {
  const contentHash = await sylaHash(bytes);

  const signed = await sylaReadResponse(
    await fetch(`${globalThis.SYLA_API}/api/artifacts/upload-url`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ artifactId, byteSize: bytes.length, contentHash }),
    })
  );

  if (!signed.ok) {
    if (signed.body?.error === "file_too_large") {
      return {
        error: `too large for your plan (over ${Math.round(signed.body.limitBytes / SYLA_MB)}MB)`,
      };
    }
    return { error: signed.body?.error ?? signed.raw ?? `upload-url HTTP ${signed.status}` };
  }

  // Already have this exact file. Nothing to send.
  if (signed.body.status === "unchanged") return { status: "unchanged" };

  const put = await fetch(signed.body.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "application/octet-stream" },
    body: bytes,
  });
  if (!put.ok) {
    const detail = await put.text().catch(() => "");
    return { error: `storage upload HTTP ${put.status}: ${detail.slice(0, 60)}` };
  }

  const processed = await sylaReadResponse(
    await fetch(`${globalThis.SYLA_API}/api/artifacts/process`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ artifactId }),
    })
  );

  if (!processed.ok) {
    if (processed.body?.error === "file_too_large") {
      return {
        error: `too large for your plan (over ${Math.round(processed.body.limitBytes / SYLA_MB)}MB)`,
      };
    }
    return { error: processed.body?.error ?? processed.raw ?? `process HTTP ${processed.status}` };
  }

  return processed.body;
}

/**
 * How much of a dataset to read before stopping.
 *
 * Enough for a header and a couple of hundred rows, which is all the profiler
 * uses. One real course holds 1080MB of csv across twelve files and the largest
 * is 659MB; at this cap the whole course costs about 768KB to describe.
 */
const SYLA_HEAD_BYTES = 64 * 1024;

/**
 * Read the beginning of a file and abandon the rest.
 *
 * Deliberately not a Range request. Canvas redirects file downloads to signed
 * storage URLs whose support for ranges varies by institution and provider, and
 * a request that is silently answered in full is indistinguishable from one
 * that was honoured until the bytes arrive. Reading the stream and cancelling
 * works the same way everywhere: the connection closes once we stop pulling.
 */
async function sylaFetchFileHead({ origin, canvasId, fallbackUrl }) {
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
    /* fall back to the stored url */
  }
  if (!url) return { error: "no url for file" };

  try {
    const res = await fetch(url, { credentials: "include" });
    if (!res.ok) return { error: `download HTTP ${res.status}` };
    if (!res.body) return { error: "no response body" };

    const reader = res.body.getReader();
    const parts = [];
    let read = 0;
    while (read < SYLA_HEAD_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      read += value.length;
    }
    // Truncated only if we stopped early. A small file read to the end is not
    // truncated, and saying otherwise would make its exact row count an
    // estimate for no reason.
    let truncated = read >= SYLA_HEAD_BYTES;
    if (truncated) await reader.cancel().catch(() => {});

    const buf = new Uint8Array(read);
    let at = 0;
    for (const part of parts) {
      buf.set(part.subarray(0, Math.min(part.length, read - at)), at);
      at += part.length;
      if (at >= read) break;
    }
    // Lossy on purpose: a cut in the middle of a multi-byte character produces
    // a replacement char in one field of the final row, and the profiler drops
    // that row anyway.
    return { head: new TextDecoder("utf-8", { fatal: false }).decode(buf), truncated };
  } catch (e) {
    return { error: `download threw: ${e.message}` };
  }
}

/** Describe datasets without ingesting them. */
async function sylaProfileDatasets({ origin, token, label, needHeads, on }) {
  let profiled = 0;
  for (const [i, file] of needHeads.entries()) {
    on({ type: "file", label, index: i + 1, total: needHeads.length, title: file.title });
    try {
      const head = await sylaFetchFileHead({
        origin,
        canvasId: file.canvasId,
        fallbackUrl: file.sourceUrl,
      });
      if (head.error) continue;

      const res = await sylaReadResponse(
        await fetch(`${globalThis.SYLA_API}/api/artifacts/profile`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            artifactId: file.artifactId,
            head: head.head,
            truncated: head.truncated,
          }),
        })
      );
      if (res.ok && res.body?.status === "parsed") profiled += 1;
    } catch {
      // A dataset Syla cannot describe is the state it was already in.
    }
  }
  return profiled;
}

async function sylaUploadFiles({ tabId, origin, token, label, needFiles, pageBudget, on }) {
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

      const body = await sylaSendFile({
        token,
        artifactId: file.artifactId,
        bytes: download.bytes,
      });

      if (body.status === "parsed") {
        parsed += 1;
        chunks += body.chunks ?? 0;
        // The bytes are still in hand and the parse just succeeded, so this
        // is the cheapest moment the page renders will ever have: no second
        // download, ever. Best-effort; a render failure is a missing
        // enrichment, not a failed sync, and the backlog pass will retry it.
        if (globalThis.sylaRenderArtifact && body.pageCount >= 1) {
          try {
            await sylaRenderArtifact({
              token,
              artifactId: file.artifactId,
              bytes: download.bytes,
              from: 1,
              budget: pageBudget,
              on,
            });
          } catch {
            /* the backlog pass owns retries */
          }
        }
      } else if (body.status === "unchanged") {
        parsed += 1;
      } else {
        failed += 1;
        // Already phrased for a student by sylaSendFile: the ceiling comes from
        // the server so it is never hardcoded here, and a platform-level
        // rejection arrives as its status rather than as a JSON parse error.
        note(body.error ?? body.status ?? "upload failed");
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
async function sylaRunSync({ token, selected, tabId, origin, trigger = "manual", on = () => {} }) {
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

  // One page-render budget for the whole run, shared by the fresh-file path
  // and the backlog pass, so a single sync's work stays bounded no matter how
  // large the corpus behind it is. Resumability makes the cap free: whatever
  // does not fit renders on the next wake.
  const pageBudget = { left: typeof SYLA_PAGES_PER_SYNC === "number" ? SYLA_PAGES_PER_SYNC : 0 };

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
        // The server applies the plan's sync-interval floor to scheduled runs
        // and never to a person pressing the button, so it has to be told which
        // this is. See packages/core/src/syla.ts.
        body: JSON.stringify({ ...payload, trigger }),
      });
      const body = await res.json();
      on({ type: "course", label, ok: res.ok, body, payload });

      if (res.ok) {
        summary.synced += 1;
        if (body.needFiles?.length) {
          await sylaUploadFiles({
            tabId,
            origin,
            token,
            label,
            needFiles: body.needFiles,
            pageBudget,
            on,
          });
        }
        // Only with a granted origin. The head read streams and cancels, which
        // the injected-script path cannot do: it has to return a serialisable
        // value, so it would have to buffer the whole 659MB to hand back a
        // prefix of it, which is the exact thing this avoids.
        if (origin && body.needHeads?.length) {
          await sylaProfileDatasets({ origin, token, label, needHeads: body.needHeads, on });
        }
      } else if (res.status === 409 && body.error === "sync_not_due") {
        // Not a failure. The background alarm woke early, or a second browser
        // already synced this course, and the server is saying there is nothing
        // to do yet. Counting it as an error would put a red line on the
        // dashboard for the product working exactly as the plan describes.
        summary.skipped = (summary.skipped ?? 0) + 1;
        summary.nextDueAt = body.nextDueAt ?? summary.nextDueAt;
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

  // Backfill page renders for everything that predates this feature or died
  // mid-document, from Syla's own stored copies. After indexing on purpose:
  // searchable text is the product, page images enrich it.
  if (globalThis.sylaRenderBacklog && pageBudget.left > 0) {
    try {
      const pages = await sylaRenderBacklog({ token, budget: pageBudget, on });
      summary.pagesRendered = pages.rendered;
    } catch {
      /* enrichment only; the next run resumes from the server's counter */
    }
  }

  return summary;
}

globalThis.sylaRunSync = sylaRunSync;
