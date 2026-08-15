/**
 * Syla Canvas collector.
 *
 * Injected into the tab the student is already viewing, so every request below
 * is a first-party, same-origin call carrying the session cookie Canvas already
 * issued them. That is the whole trick: no developer key, no personal access
 * token, no institutional approval, no password.
 *
 * Returns payloads shaped like @syla/core's IngestPayload. The popup posts them
 * to /api/ingest. This file deliberately holds no credentials and does no
 * uploading; it reads Canvas and hands back structured data.
 */

(() => {
  /**
   * Which Canvas to read.
   *
   * Injected into a tab this is the page's own origin. Imported by the service
   * worker it must be told, because there the origin is the extension itself.
   * Everything below goes through this rather than location.origin so one file
   * serves both, and background sync cannot drift from what the popup does.
   */
  /*
   * Resolved when a collection RUNS, not when this file loads.
   *
   * As a const this captured its value at evaluation time. In a tab that is
   * correct: the file is injected fresh and location.origin is Canvas. In the
   * service worker it is a ten-day outage: importScripts evaluates this at
   * worker boot, before any sync has set __SYLA_ORIGIN, so the fallback froze
   * ORIGIN as chrome-extension://<id> forever. Every scheduled collection
   * then fetched the extension's own origin, failed instantly, produced zero
   * payloads, and rescheduled itself twelve hours out with nothing but an
   * amber badge to say so. The server never saw a single scheduled run.
   */
  let ORIGIN = globalThis.__SYLA_ORIGIN ?? location.origin;

  const PER_PAGE = 100;
  // ~3 to 5 requests a second. Randomised rather than fixed: a request landing
  // every 260ms exactly is a metronome, and the regularity is more identifiable
  // as automation than the rate itself.
  const THROTTLE_MIN_MS = 200;
  const THROTTLE_MAX_MS = 340;
  const throttleMs = () =>
    THROTTLE_MIN_MS + Math.floor(Math.random() * (THROTTLE_MAX_MS - THROTTLE_MIN_MS));
  const MAX_PAGES = 20;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function nextPageUrl(linkHeader) {
    if (!linkHeader) return null;
    for (const part of linkHeader.split(",")) {
      const m = part.match(/<([^>]+)>\s*;\s*rel="next"/);
      if (m) return m[1];
    }
    return null;
  }

  // Throttles and hiccups are retried; refusals are not. Canvas fronts vary
  // by school and a single 429 or gateway blip killing a whole endpoint's
  // collection turns one slow second into "assignments missing" for the term.
  const RETRYABLE = new Set([429, 502, 503, 504]);
  const MAX_RETRIES = 3;

  /** Follows Canvas's RFC 5988 Link pagination. A first page is not a course. */
  async function getAll(path, { cap = MAX_PAGES, onCap } = {}) {
    let url = path.startsWith("http") ? path : `${ORIGIN}${path}`;
    const out = [];
    let pages = 0;

    while (url && pages < cap) {
      let res;
      for (let attempt = 0; ; attempt++) {
        res = await fetch(url, {
          credentials: "include",
          headers: { Accept: "application/json+canvas-string-ids, application/json" },
        });
        if (res.ok || !RETRYABLE.has(res.status) || attempt >= MAX_RETRIES) break;
        // Honor Retry-After when Canvas names a delay, otherwise back off
        // exponentially with jitter. Capped so a hostile header cannot park
        // the sync for minutes.
        const named = Number(res.headers.get("Retry-After"));
        const wait =
          Number.isFinite(named) && named > 0
            ? Math.min(named * 1000, 15_000)
            : 600 * 2 ** attempt + Math.floor(Math.random() * 250);
        await sleep(wait);
      }
      if (!res.ok) {
        throw Object.assign(new Error(`HTTP ${res.status} on ${url}`), { status: res.status });
      }

      const body = await res.json();
      if (Array.isArray(body)) out.push(...body);
      else out.push(body);

      url = nextPageUrl(res.headers.get("Link"));
      pages += 1;
      if (url) await sleep(throttleMs());
    }

    // Stopping at the cap with more to fetch is a partial answer, and a partial
    // answer that does not say so is indistinguishable from a complete one. A
    // student whose course exceeds this would otherwise be told Syla holds
    // their material while a chunk of it was never requested.
    if (url && onCap) onCap(out.length);

    return out;
  }

  /** Never let one blocked endpoint kill a whole course sync. */
  async function tryGetAll(path, warnings, label, opts) {
    opts = {
      ...opts,
      onCap: (got) =>
        warnings.push(`${label} truncated at ${got} items: this course has more than Syla fetched`),
    };
    try {
      return await getAll(path, opts);
    } catch (e) {
      // A session that died mid-sync is the one failure the student can fix
      // themselves, so it gets words they can act on instead of a status code.
      warnings.push(
        e.status === 401
          ? `${label}: Canvas signed you out mid-sync. Open Canvas, sign in, then sync again.`
          : `${label}: ${e.status ? `HTTP ${e.status}` : e.message}`
      );
      return null;
    }
  }

  // --- classification ------------------------------------------------------

  /**
   * Best-effort kind from a filename. Weak signal, only has to beat "other";
   * a content-based classifier runs server-side and may overwrite this.
   * Mirrors classifyArtifact in @syla/core.
   */
  function classifyArtifact(title) {
    const t = (title || "").toLowerCase();
    if (/syllabus|course\s*info|greensheet/.test(t)) return "syllabus";
    if (/rubric|grading\s*criteria/.test(t)) return "rubric";
    if (/lecture|slide|deck|lec\d|week\s*\d|chapter\s*\d|ch\d+/.test(t)) return "slides";
    if (/reading|article|paper|textbook|excerpt/.test(t)) return "reading";
    if (/homework|hw\d|problem\s*set|ps\d|assignment|lab\d|worksheet|exam|midterm|final|quiz|practice/.test(t))
      return "assignment";
    if (/transcript|recording|captions?/.test(t)) return "transcript";
    if (/notes?/.test(t)) return "note";
    return "other";
  }

  function normalizeFile(raw) {
    if (raw.locked_for_user) return null;
    if (!raw.url) return null;
    const title = raw.display_name ?? raw.filename ?? `File ${raw.id}`;
    return {
      canvasId: String(raw.id),
      title,
      kind: classifyArtifact(title),
      sourceUrl: raw.url,
      mime: raw["content-type"] ?? raw.content_type ?? null,
      byteSize: raw.size ?? null,
      contentHash: null, // computed after download, in a later pass
      updatedAtSource: raw.updated_at ?? null,
    };
  }

  // --- files, with the module-items fallback -------------------------------

  /**
   * Course files, by whichever route this school allows.
   *
   * Many institutions restrict the Files tab while leaving Modules readable,
   * so a 403 on /files is common and not fatal. In that case we walk module
   * items and resolve each File item individually. Real measurement on three
   * courses: one served /files directly, two required this fallback.
   */
  async function collectFiles(courseId, warnings) {
    const direct = await tryGetAll(
      `/api/v1/courses/${courseId}/files?per_page=${PER_PAGE}&sort=updated_at`,
      warnings,
      "files"
    );

    if (direct?.length) {
      return { files: direct.map(normalizeFile).filter(Boolean), via: "files" };
    }

    // An empty array is not the same as a working Files tab. Canvas returns 200
    // with [] when every file in the course is hidden from students, which is a
    // different institution setting from a 403 and produces the same practical
    // problem. Falling through costs one request and can recover the whole
    // course, so both cases try modules.
    const restricted = direct === null;

    // Fallback: modules -> items of type File -> resolve each file by id.
    const modules = await tryGetAll(
      `/api/v1/courses/${courseId}/modules?per_page=${PER_PAGE}&include[]=items`,
      warnings,
      "modules"
    );
    if (!modules?.length) return { files: [], via: restricted ? "none" : "files" };

    const fileIds = new Set();
    for (const mod of modules) {
      for (const item of mod.items ?? []) {
        if (item.type === "File" && item.content_id != null) {
          fileIds.add(String(item.content_id));
        }
      }
    }

    if (!fileIds.size) return { files: [], via: restricted ? "modules" : "files" };

    const files = [];
    let blocked = 0;
    for (const fileId of fileIds) {
      try {
        const res = await fetch(`${ORIGIN}/api/v1/files/${fileId}`, {
          credentials: "include",
          headers: { Accept: "application/json" },
        });
        if (!res.ok) {
          blocked += 1;
          continue;
        }
        const normalized = normalizeFile(await res.json());
        if (normalized) files.push(normalized);
      } catch {
        blocked += 1;
      }
      await sleep(throttleMs());
    }

    if (blocked) warnings.push(`${blocked} module file(s) could not be resolved`);
    return { files, via: "modules" };
  }

  // --- per course ----------------------------------------------------------

  async function collectCourse(raw) {
    const courseId = String(raw.id);
    const warnings = [];

    const [assignments, announcements, pages] = await Promise.all([
      tryGetAll(
        `/api/v1/courses/${courseId}/assignments?per_page=${PER_PAGE}&include[]=submission`,
        warnings,
        "assignments"
      ),
      tryGetAll(
        `/api/v1/courses/${courseId}/discussion_topics?only_announcements=true&per_page=${PER_PAGE}`,
        warnings,
        "announcements"
      ),
      // include[]=body is not optional in practice. The list endpoint returns
      // page metadata only, so without it every course page indexes as a title
      // with no content. Invisible on a corpus with no Pages, which is why it
      // survived: courses that keep their syllabus, schedule, and instructions
      // in Pages would have had none of it.
      tryGetAll(
        `/api/v1/courses/${courseId}/pages?per_page=${PER_PAGE}&include[]=body`,
        warnings,
        "pages"
      ),
    ]);

    await sleep(throttleMs());
    const { files, via } = await collectFiles(courseId, warnings);
    if (via === "modules") warnings.push("files reached through modules (Files tab restricted)");

    return {
      schemaVersion: 1,
      canvasBaseUrl: ORIGIN,
      collectedAt: new Date().toISOString(),
      course: {
        canvasCourseId: courseId,
        code: raw.course_code ?? null,
        name: raw.name ?? raw.course_code ?? `Course ${courseId}`,
        professor: raw.teachers?.[0]?.display_name ?? null,
        term: raw.term?.name ?? null,
        termSourceId: String(raw.term?.id ?? raw.enrollment_term_id ?? "") || null,
        termStartsAt: raw.term?.start_at ?? null,
        termEndsAt: raw.term?.end_at ?? null,
        canvasUrl: `${ORIGIN}/courses/${courseId}`,
      },
      assignments: (assignments ?? []).map((a) => ({
        canvasId: String(a.id),
        title: a.name ?? `Assignment ${a.id}`,
        descriptionHtml: a.description ?? null,
        dueAt: a.due_at ?? null,
        unlockAt: a.unlock_at ?? null,
        lockAt: a.lock_at ?? null,
        pointsPossible: a.points_possible ?? null,
        submissionTypes: a.submission_types ?? [],
        htmlUrl: a.html_url ?? null,
        workflowState: a.workflow_state ?? null,
        submittedAt: a.submission?.submitted_at ?? null,
        score: a.submission?.score ?? null,
        grade: a.submission?.grade ?? null,
        rubric: a.rubric ?? null,
        updatedAtSource: a.updated_at ?? null,
      })),
      announcements: (announcements ?? []).map((n) => ({
        canvasId: String(n.id),
        title: n.title ?? "Announcement",
        bodyHtml: n.message ?? null,
        author: n.author?.display_name ?? n.user_name ?? null,
        postedAt: n.posted_at ?? n.created_at ?? null,
        htmlUrl: n.html_url ?? null,
      })),
      files,
      pages: (pages ?? [])
        .map((p) => {
          const canvasId = p.page_id ?? p.url;
          if (!canvasId) return null;
          return {
            canvasId: String(canvasId),
            title: p.title ?? "Page",
            bodyHtml: p.body ?? null,
            htmlUrl: p.html_url ?? null,
            updatedAtSource: p.updated_at ?? null,
          };
        })
        .filter(Boolean),
      warnings,
    };
  }

  // --- entry point ---------------------------------------------------------

  async function collect() {
    // Re-resolve per run: the worker sets __SYLA_ORIGIN just before calling.
    ORIGIN = globalThis.__SYLA_ORIGIN ?? location.origin;
    const result = { origin: ORIGIN, user: null, payloads: [], errors: [] };

    try {
      const res = await fetch(`${ORIGIN}/api/v1/users/self`, {
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      if (!res.ok) {
        result.errors.push(
          res.status === 401
            ? "Not signed in to Canvas on this tab."
            : `users/self returned HTTP ${res.status}.`
        );
        return result;
      }
      const me = await res.json();
      result.user = { id: String(me.id), name: me.name ?? null };
    } catch (e) {
      result.errors.push(`Not a Canvas host, or it is unreachable: ${e.message}`);
      return result;
    }

    let courses;
    try {
      courses = (
        await getAll(
          `/api/v1/courses?enrollment_state=active&per_page=${PER_PAGE}` +
            `&include[]=teachers&include[]=term`
        )
      ).filter((c) => c && !c.access_restricted_by_date);
    } catch (e) {
      result.errors.push(`Could not list courses: ${e.message}`);
      return result;
    }

    // The popup writes the student's chosen course ids into this global before
    // injecting the collector. Both injections share one isolated world, so the
    // value survives. Without a selection we collect nothing rather than
    // everything: syncing a student's entire Canvas history by accident is a
    // much worse failure than syncing none of it.
    const selected = globalThis.__SYLA_SELECTED_COURSES;
    if (!Array.isArray(selected)) {
      result.errors.push("No course selection was provided.");
      return result;
    }

    const availableIds = courses.map((c) => String(c.id));
    courses = courses.filter((c) => selected.includes(String(c.id)));

    // A selected course that Canvas no longer lists must say so. Silently
    // dropping it looks exactly like the sync being broken, because from the
    // student's side they picked a class and nothing happened.
    const missing = selected.filter((id) => !availableIds.includes(String(id)));
    if (missing.length) {
      result.errors.push(
        `Selected but not returned by Canvas: ${missing.join(", ")}. ` +
          `Canvas listed: ${availableIds.join(", ")}. ` +
          `Re-pick your classes to clear this.`
      );
    }
    result.selectionDebug = { selected, availableIds, matched: courses.length };

    for (const course of courses) {
      try {
        result.payloads.push(await collectCourse(course));
      } catch (e) {
        result.errors.push(`${course.course_code ?? course.id}: ${e.message}`);
      }
      await sleep(throttleMs());
    }

    return result;
  }

  // Expose for the service worker, which imports this file for its function.
  globalThis.sylaCollect = collect;

  // Auto-run only when injected into a page. Importing this in the extension
  // must not fire a collection against the extension's own origin.
  if (location.protocol !== "chrome-extension:") return collect();
})();
