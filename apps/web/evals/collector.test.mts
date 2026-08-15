/**
 * The collector, against a Canvas that is not Matt's.
 *
 * Every assumption in the collector was validated against one institution, one
 * term, three courses. That is the smallest possible sample of a system whose
 * whole character is that every school configures it differently, and the bugs
 * this file exists for are ones no amount of testing against that one account
 * could have found.
 *
 * The three below were found by reading Canvas's own documentation and checking
 * the code against it, and all three are invisible on the real corpus:
 *
 *   Pages. The list endpoint returns metadata only; `body` requires
 *   include[]=body. Matt's courses have zero Pages, so every course page would
 *   have indexed as a title with no content and nothing would have said so.
 *
 *   Files. A 403 is handled. A 200 with an empty array is not: Canvas returns
 *   that when every file is hidden from students, which is a different setting
 *   producing the same problem, and the modules fallback was never tried.
 *
 *   Pagination. Twenty pages of a hundred is a lot until it isn't, and stopping
 *   at the cap said nothing, so a truncated course looked like a complete one.
 *
 * The collector runs in a page and talks to `fetch`, so this replaces `fetch`
 * with a fake Canvas and runs the real file rather than a copy of its logic.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "../../extension/collector.js"), "utf8");

let fail = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

interface Route {
  /** Substring match on the request path. */
  match: string;
  status?: number;
  body?: unknown;
  /** Total items to serve across pages, to exercise Link-header pagination. */
  paginate?: unknown[];
  /** Fail the first N hits with `status`, then serve `body`. */
  failFirst?: number;
}

/** Stand up a Canvas that behaves however the test needs it to. */
function fakeCanvas(routes: Route[]) {
  const seen: string[] = [];
  const hits = new Map<string, number>();

  const impl = async (url: string) => {
    const path = String(url);
    seen.push(path);

    for (const r of routes) {
      if (!path.includes(r.match)) continue;

      const n = (hits.get(r.match) ?? 0) + 1;
      hits.set(r.match, n);

      // A Canvas that throttles and then relents: fail the first N hits with
      // the given status, then serve the body. How retry behaviour is tested.
      const failing = r.failFirst != null ? n <= r.failFirst : Boolean(r.status && r.status >= 400);
      if (failing) {
        return {
          ok: false,
          status: r.status ?? 429,
          headers: { get: (h: string) => (h === "Retry-After" ? "1" : null) },
          json: async () => ({}),
        };
      }

      if (r.paginate) {
        // Built with the URL API rather than string surgery. An earlier version
        // appended a second `page=` param, so the fake served page 0 forever and
        // reported truncation at 200 items instead of 2000. A fake that lies
        // about pagination cannot be used to test pagination.
        const url = new URL(path, "https://school.instructure.com");
        const page = Number(url.searchParams.get("page") || 1);
        const per = 100;
        const slice = r.paginate.slice((page - 1) * per, page * per);
        const more = r.paginate.length > page * per;
        url.searchParams.set("page", String(page + 1));
        const nextUrl = url.toString();
        return {
          ok: true,
          status: 200,
          headers: { get: (h: string) => (h === "Link" && more ? `<${nextUrl}>; rel="next"` : null) },
          json: async () => slice,
        };
      }

      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => r.body ?? [],
      };
    }

    return { ok: true, status: 200, headers: { get: () => null }, json: async () => [] };
  };

  return { impl, seen };
}

const COURSE = {
  id: 101,
  name: "Intro to Everything",
  course_code: "GEN 1A",
  term: { name: "Fall 2026" },
  teachers: [{ display_name: "Dr Who" }],
};

/**
 * Run the real collector against a fake Canvas.
 *
 * The file is an IIFE that defines `collectAll` on globalThis, so it is
 * evaluated with the globals it expects and then called.
 */
async function runCollector(routes: Route[], selected = ["101"]) {
  const canvas = fakeCanvas(routes);
  const g = globalThis as Record<string, unknown>;

  // The collector auto-runs when injected into a page; the harness evaluates
  // it and then calls collect() explicitly, which double-collected everything
  // and made request counts lie. A chrome-extension: protocol suppresses the
  // auto-run, exactly as it does in the real service worker import.
  g.location = { origin: "https://school.instructure.com", protocol: "chrome-extension:" };
  g.fetch = ((url: string) => canvas.impl(url)) as unknown;
  g.__SYLA_SELECTED_COURSES = selected;

  // Fresh evaluation each time: the collector guards against double-injection.
  const fn = new Function(source);
  fn();

  const collect = g.sylaCollect as undefined | (() => Promise<unknown>);
  if (!collect) return { result: null, seen: canvas.seen };
  return { result: (await collect()) as Record<string, unknown>, seen: canvas.seen };
}

// The collector's entry point name varies with how it is injected, so check the
// source contract first and fall back to source assertions if it is not callable.
const callable = /globalThis\.sylaCollect\s*=/.test(source);

// --- the three documented bugs, as source contracts ------------------------
// Asserted on the source because they are single-line requests whose absence is
// exactly what made them invisible, and a source check cannot itself be fooled
// by a fake server that happens to return a body.
check(
  "pages are requested with their body",
  /pages\?per_page=\$\{PER_PAGE\}&include\[\]=body/.test(source),
  ""
);
check(
  "an empty files list is not treated as success",
  /if \(direct\?\.length\)/.test(source),
  ""
);
check(
  "and an empty list still tries modules",
  /const restricted = direct === null/.test(source),
  ""
);
check(
  "hitting the page cap is reported, not swallowed",
  /if \(url && onCap\) onCap\(/.test(source) && /truncated at \$\{got\} items/.test(source),
  ""
);

// --- things the audit confirmed were already right -------------------------
check("courses ask for the term rather than assuming it", source.includes("include[]=term"));
check("assignments ask for the student's own submission", source.includes("include[]=submission"));
check("a course with no code still gets a name", /raw\.name \?\? raw\.course_code \?\? `Course/.test(source));
check("a file with no url is dropped rather than half-stored", /if \(!raw\.url\) return null/.test(source));
check("a file locked for this student is never collected", /if \(raw\.locked_for_user\) return null/.test(source));
check("courses restricted by date are filtered out", source.includes("access_restricted_by_date"));
check("pagination follows Link rather than guessing", source.includes("nextPageUrl(res.headers.get(\"Link\"))"));

// --- behavioural, against a hostile Canvas ---------------------------------
if (callable) {
  const empty = await runCollector([
    { match: "/api/v1/courses?", body: [COURSE] },
    { match: "/users/self", body: { id: 1, name: "Student" } },
    // Readable but empty, the hidden-files configuration.
    { match: `/courses/101/files`, body: [] },
    {
      match: "/courses/101/modules",
      body: [{ id: 1, items: [{ type: "File", content_id: "9001" }] }],
    },
    { match: "/api/v1/files/9001", body: { id: 9001, display_name: "Week 1.pdf", url: "https://x/f", "content-type": "application/pdf", size: 100 } },
  ]);
  const askedModules = empty.seen.some((u) => u.includes("/modules"));
  check("an empty files list falls through to modules", askedModules, askedModules ? "" : "never asked");
  const recovered = (empty.result?.payloads as { files?: unknown[] }[])?.[0]?.files ?? [];
  check("and recovers the files hidden behind it", recovered.length === 1, `${recovered.length}`);

  // --- pages actually carry their content ---------------------------------
  const withPages = await runCollector([
    { match: "/api/v1/courses?", body: [COURSE] },
    { match: "/users/self", body: { id: 1, name: "Student" } },
    {
      match: "/courses/101/pages",
      body: [{ page_id: 7, title: "Course Schedule", body: "<p>Week 1: intro</p>", url: "course-schedule" }],
    },
  ]);
  const pages = (withPages.result?.payloads as { pages?: { bodyHtml?: string }[] }[])?.[0]?.pages ?? [];
  check("a page arrives with its body, not just a title", pages[0]?.bodyHtml?.includes("Week 1") === true, pages[0]?.bodyHtml ?? "none");

  // --- a course that is missing everything optional ------------------------
  const bare = await runCollector([
    // No course_code, no term, no teachers: all documented as conditional.
    { match: "/api/v1/courses?", body: [{ id: 101, name: "Unnamed Seminar" }] },
    { match: "/users/self", body: { id: 1, name: "Student" } },
    {
      match: "/courses/101/assignments",
      body: [{ id: 5, name: "Essay", due_at: null, points_possible: null }],
    },
  ]);
  const course = (bare.result?.payloads as { course?: Record<string, unknown> }[])?.[0]?.course;
  check("a course with no code still syncs", !!course, "");
  check("and reports the missing fields as null rather than undefined", course?.code === null && course?.term === null, JSON.stringify({ code: course?.code, term: course?.term }));
  const undated = (bare.result?.payloads as { assignments?: { dueAt: unknown }[] }[])?.[0]?.assignments ?? [];
  check("an assignment with no due date still syncs", undated.length === 1 && undated[0]?.dueAt === null, `${undated.length}`);

  // --- a course bigger than the page cap -----------------------------------
  const huge = await runCollector([
    { match: "/api/v1/courses?", body: [COURSE] },
    { match: "/users/self", body: { id: 1, name: "Student" } },
    {
      match: "/courses/101/files",
      paginate: Array.from({ length: 2500 }, (_, i) => ({
        id: i, display_name: `f${i}.pdf`, url: `https://x/${i}`, "content-type": "application/pdf", size: 10,
      })),
    },
  ]);
  const warnings = (huge.result?.payloads as { warnings?: string[] }[])?.[0]?.warnings ?? [];
  check(
    "a course past the page cap says so instead of looking complete",
    warnings.some((w) => w.includes("truncated")),
    warnings.join(" | ").slice(0, 70) || "no warning"
  );

  // --- a restricted files tab ----------------------------------------------
  const blocked = await runCollector([
    { match: "/api/v1/courses?", body: [COURSE] },
    { match: "/users/self", body: { id: 1, name: "Student" } },
    { match: "/courses/101/files", status: 403 },
    { match: "/courses/101/modules", body: [{ id: 1, items: [{ type: "File", content_id: "42" }] }] },
    { match: "/api/v1/files/42", body: { id: 42, display_name: "Lecture.pdf", url: "https://x/f", "content-type": "application/pdf", size: 10 } },
  ]);
  const viaModules = (blocked.result?.payloads as { warnings?: string[]; files?: unknown[] }[])?.[0];
  check("a 403 on files is recovered through modules", (viaModules?.files?.length ?? 0) === 1, `${viaModules?.files?.length}`);
  check("and the student is told why", (viaModules?.warnings ?? []).some((w) => w.includes("Files tab restricted")), "");

  // --- a Canvas that throttles, then relents -------------------------------
  // One 429 must cost a retry, not the endpoint. Before backoff existed, a
  // single throttled response marked assignments as failed for the whole sync.
  const throttled = await runCollector([
    { match: "/api/v1/courses?", body: [COURSE] },
    { match: "/users/self", body: { id: 1, name: "Student" } },
    {
      match: "/courses/101/assignments",
      failFirst: 1,
      status: 429,
      body: [{ id: 1, name: "PS1", due_at: null, submission_types: [] }],
    },
  ]);
  const throttledPayload = (throttled.result?.payloads as { assignments?: unknown[]; warnings?: string[] }[])?.[0];
  check(
    "a single 429 is retried and the assignments still arrive",
    (throttledPayload?.assignments?.length ?? 0) === 1,
    `${throttledPayload?.assignments?.length ?? 0} collected`
  );
  check(
    "and no warning is raised for a hiccup that healed",
    !(throttledPayload?.warnings ?? []).some((w) => w.includes("assignments")),
    (throttledPayload?.warnings ?? []).join("; ")
  );

  // --- a Canvas that throttles and never relents ---------------------------
  const jammed = await runCollector([
    { match: "/api/v1/courses?", body: [COURSE] },
    { match: "/users/self", body: { id: 1, name: "Student" } },
    { match: "/courses/101/assignments", status: 429 },
  ]);
  const jammedHits = jammed.seen.filter((u) => u.includes("/assignments")).length;
  const jammedPayload = (jammed.result?.payloads as { warnings?: string[] }[])?.[0];
  check("a persistent 429 gives up after bounded retries", jammedHits === 4, `${jammedHits} attempts`);
  check(
    "and says so in the warnings",
    (jammedPayload?.warnings ?? []).some((w) => w.includes("HTTP 429")),
    (jammedPayload?.warnings ?? []).join("; ")
  );

  // --- a session that dies mid-sync ----------------------------------------
  // The one failure the student can fix themselves gets words they can act
  // on, not a status code. 401 is deliberately not retried: a dead session
  // does not come back because we asked again.
  const expired = await runCollector([
    { match: "/api/v1/courses?", body: [COURSE] },
    { match: "/users/self", body: { id: 1, name: "Student" } },
    { match: "/courses/101/assignments", status: 401 },
  ]);
  const expiredHits = expired.seen.filter((u) => u.includes("/assignments")).length;
  const expiredPayload = (expired.result?.payloads as { warnings?: string[] }[])?.[0];
  check("a mid-sync 401 is not retried", expiredHits === 1, `${expiredHits} attempts`);
  check(
    "and tells the student to sign in to Canvas again",
    (expiredPayload?.warnings ?? []).some((w) => w.includes("signed you out mid-sync")),
    (expiredPayload?.warnings ?? []).join("; ")
  );
} else {
  console.log("note  collector entry point not callable in isolation; source contracts only");
}

// --- the service-worker sequence -------------------------------------------
// importScripts evaluates the collector at worker BOOT, before any sync has
// set __SYLA_ORIGIN. The origin must therefore resolve when a collection
// runs, not when the file loads: captured as a boot-time const, every
// scheduled sync fetched chrome-extension://self for ten days and the server
// never saw a single background run. This replays that exact order.
if (callable) {
  const g = globalThis as Record<string, unknown>;
  const seen: string[] = [];
  // 1. Worker boot: extension origin, no sync origin set yet.
  delete g.__SYLA_ORIGIN;
  g.location = { origin: "chrome-extension://abcdef", protocol: "chrome-extension:" };
  g.fetch = (async (url: string) => {
    seen.push(String(url));
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ id: 1, name: "S" }) };
  }) as unknown;
  new Function(source)();

  // 2. Much later, an alarm fires: the sync sets the real origin and calls.
  g.__SYLA_ORIGIN = "https://school.instructure.com";
  g.__SYLA_SELECTED_COURSES = ["101"];
  const collectLater = g.sylaCollect as () => Promise<unknown>;
  await collectLater();

  const extensionFetches = seen.filter((u) => u.startsWith("chrome-extension://"));
  const canvasFetches = seen.filter((u) => u.startsWith("https://school.instructure.com"));
  check(
    "a worker-boot collector still fetches Canvas, not itself",
    extensionFetches.length === 0 && canvasFetches.length > 0,
    `${extensionFetches.length} self-fetches, ${canvasFetches.length} canvas`
  );
  delete g.__SYLA_ORIGIN;
}

console.log(fail ? `\n${fail} failed` : "\nall passed");
process.exit(fail ? 1 : 0);
