/**
 * Page rendering, run for real against a fake pdf.js and a fake server.
 *
 * The renderer lives in the extension and its two hard behaviours are exactly
 * the ones a manual test never exercises: what happens when the server says
 * 409 out_of_order (another device got ahead), and what happens when the run
 * budget dies mid-document. Both are resumption logic, both were designed on
 * paper, and paper designs of resumption logic are where off-by-ones live.
 *
 * The real pages.js executes here with pdfjsLib, OffscreenCanvas, and fetch
 * replaced; the source-contract half then pins the load-order and packaging
 * facts that only break at install time, plus the client/server constants that
 * must agree (byte cap, page cap) because each side enforces its half blind.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const ext = (f: string) => readFileSync(join(here, "../../extension", f), "utf8");
const pagesSource = ext("pages.js");
const syncSource = ext("sync.js");
const backgroundSource = ext("background.js");
const popupHtml = ext("popup.html");
const buildSh = ext("build.sh");
const routeSource = readFileSync(
  join(here, "../src/app/api/artifacts/pages/route.ts"),
  "utf8"
);
const toolsSource = readFileSync(join(here, "../src/lib/mcp/tools.ts"), "utf8");
const rpcSource = readFileSync(join(here, "../src/lib/mcp/rpc.ts"), "utf8");

let fail = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

/* ------------------------------------------------------------------ */
/* Behavioural: the real renderer against a scripted server            */
/* ------------------------------------------------------------------ */

interface Posted {
  page: number;
}

function makeHarness(opts: {
  numPages: number;
  /** page -> response override; default is 200 {stored:true} */
  respond?: (page: number, callIndex: number) => { status: number; body: unknown } | undefined;
}) {
  const posted: Posted[] = [];
  let calls = 0;

  const g = globalThis as Record<string, unknown>;
  g.SYLA_API = "https://fake";
  g.OffscreenCanvas = class {
    getContext() {
      return {};
    }
    async convertToBlob() {
      return { size: 100_000 }; // well under the cap; shrink loop not the subject here
    }
  };
  g.pdfjsLib = {
    getDocument: () => ({
      promise: Promise.resolve({
        numPages: opts.numPages,
        getPage: async () => ({
          getViewport: ({ scale }: { scale: number }) => ({ width: 800 * scale, height: 600 * scale }),
          render: () => ({ promise: Promise.resolve() }),
        }),
        destroy: async () => {},
      }),
    }),
  };
  g.fetch = async (_url: string, init?: { headers?: Record<string, string> }) => {
    const page = Number(init?.headers?.["x-syla-page"]);
    const override = opts.respond?.(page, calls++);
    const res = override ?? { status: 200, body: { stored: true, page } };
    if (res.status === 200) posted.push({ page });
    return {
      ok: res.status === 200,
      status: res.status,
      text: async () => JSON.stringify(res.body),
    };
  };
  // pages.js calls sync.js's reader; provide the same contract.
  g.sylaReadResponse = async (res: { ok: boolean; status: number; text: () => Promise<string> }) => {
    const text = await res.text();
    return { ok: res.ok, status: res.status, body: JSON.parse(text) };
  };

  return { posted };
}

// A real PDF header so the magic check passes.
const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);

// eslint-disable-next-line no-eval
(0, eval)(pagesSource);
const render = (globalThis as Record<string, unknown>).sylaRenderArtifact as (args: {
  token: string;
  artifactId: string;
  bytes: Uint8Array;
  from?: number;
  budget?: { left: number };
  on?: (e: unknown) => void;
}) => Promise<{ rendered: number }>;

{
  // Plain run: every page posts, in order, from 1.
  const h = makeHarness({ numPages: 5 });
  const out = await render({ token: "t", artifactId: "a", bytes: pdfBytes, budget: { left: 100 } });
  check("renders every page once, in order", JSON.stringify(h.posted.map((p) => p.page)) === "[1,2,3,4,5]");
  check("reports the count it rendered", out.rendered === 5);
}

{
  // Resume: from=4 renders only the gap.
  const h = makeHarness({ numPages: 5 });
  const out = await render({ token: "t", artifactId: "a", bytes: pdfBytes, from: 4, budget: { left: 100 } });
  check("resumes from the counter, not page 1", JSON.stringify(h.posted.map((p) => p.page)) === "[4,5]");
  check("resume count is the gap only", out.rendered === 2);
}

{
  // Budget dies mid-document: stops exactly at zero, no overshoot.
  const budget = { left: 3 };
  const h = makeHarness({ numPages: 10 });
  const out = await render({ token: "t", artifactId: "a", bytes: pdfBytes, budget });
  check("budget stops the run mid-document", out.rendered === 3 && h.posted.length === 3);
  check("budget lands exactly on zero", budget.left === 0);
}

{
  // 409 out_of_order with a forward `next`: the renderer jumps to it.
  const h = makeHarness({
    numPages: 6,
    respond: (page) =>
      page === 1 ? { status: 409, body: { error: "out_of_order", rendered: 3, next: 4 } } : undefined,
  });
  const out = await render({ token: "t", artifactId: "a", bytes: pdfBytes, budget: { left: 100 } });
  check("follows the server's next on 409", JSON.stringify(h.posted.map((p) => p.page)) === "[4,5,6]");
  check("409 jump does not count skipped pages", out.rendered === 3);
}

{
  // 409 whose `next` points backwards: refuse the infinite loop.
  const h = makeHarness({
    numPages: 6,
    respond: (page) =>
      page === 3 ? { status: 409, body: { error: "out_of_order", rendered: 1, next: 2 } } : undefined,
  });
  const out = await render({ token: "t", artifactId: "a", bytes: pdfBytes, from: 3, budget: { left: 100 } });
  check("a backwards next ends the pass instead of looping", out.rendered === 0 && h.posted.length === 0);
}

{
  // A hard failure mid-document ends this document quietly.
  const h = makeHarness({
    numPages: 6,
    respond: (page) => (page === 3 ? { status: 500, body: { error: "storage_failed" } } : undefined),
  });
  const out = await render({ token: "t", artifactId: "a", bytes: pdfBytes, budget: { left: 100 } });
  check("server failure stops the document, keeps what landed", out.rendered === 2);
}

{
  // Not a PDF: nothing rendered, nothing thrown.
  makeHarness({ numPages: 5 });
  const out = await render({
    token: "t",
    artifactId: "a",
    bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
    budget: { left: 100 },
  });
  check("non-PDF bytes are refused by magic, not by crash", out.rendered === 0);
}

/* ------------------------------------------------------------------ */
/* Contracts the harness cannot execute                                */
/* ------------------------------------------------------------------ */

// Client and server enforce the same caps blind; they must agree.
check(
  "byte cap agrees on both sides (600KB)",
  pagesSource.includes("600 * 1024") && routeSource.includes("600 * 1024")
);
check(
  "page cap is MAX_INDEXABLE_PAGES on both sides",
  pagesSource.includes("SYLA_PAGE_CAP = 150") && routeSource.includes("MAX_INDEXABLE_PAGES")
);

// Load order: pdf.js halves, then pages.js, then sync.js, in both hosts.
const orderOf = (src: string, names: string[]) => {
  const at = names.map((n) => src.indexOf(n));
  return at.every((i) => i >= 0) && at.every((i, k) => k === 0 || i > at[k - 1]);
};
check(
  "worker loads pdf.js -> worker half -> pages.js -> sync.js",
  orderOf(backgroundSource, [
    '"vendor/pdf.min.js"',
    '"vendor/pdf.worker.min.js"',
    '"pages.js"',
    '"sync.js"',
  ])
);
check(
  "popup loads the same files in the same order",
  orderOf(popupHtml, [
    'src="vendor/pdf.min.js"',
    'src="vendor/pdf.worker.min.js"',
    'src="pages.js"',
    'src="sync.js"',
  ])
);

// Packaging: the vendor dir must be staged, or the store build installs a
// worker whose importScripts throws on wake.
check("build.sh stages the vendor directory", buildSh.includes("cp -r vendor"));

// pdf.js runs under MV3 CSP; its eval font path must be opted out.
check("getDocument disables the eval font path", pagesSource.includes("isEvalSupported: false"));

// getDocument transfers its buffer; the caller's bytes must survive.
check("renderer hands pdf.js a copy of the bytes", pagesSource.includes("bytes.slice()"));

// Sync wiring: fresh files render from the upload loop, backlog runs after
// indexing, and both draw from one budget.
check(
  "upload loop renders fresh files with the shared budget",
  syncSource.includes("sylaRenderArtifact") && syncSource.includes("budget: pageBudget")
);
check("backlog pass runs after indexing", syncSource.includes("sylaRenderBacklog"));
check(
  "rendering is guarded so a popup without pdf.js still syncs",
  syncSource.includes("globalThis.sylaRenderArtifact &&") &&
    syncSource.includes("globalThis.sylaRenderBacklog &&")
);

// The server side of the trifecta: view_page exists, checks ownership before
// bytes, and rides the rpc media pass-through rather than the JSON framing.
check(
  "view_page queries by user_id before touching storage",
  /view_page[\s\S]{0,2000}\.eq\("user_id", userId\)/.test(toolsSource)
);
check("view_page returns an MCP image block", /mcpContent[\s\S]{0,400}type: "image"/.test(toolsSource));
check("rpc passes mcpContent through verbatim", rpcSource.includes('"mcpContent" in result'));
check(
  "unrendered pages answer with how far rendering got",
  toolsSource.includes("are rendered so far") && toolsSource.includes("next sync")
);

// Contiguity on the server: the counter only advances in sequence, guarded
// against concurrent writers.
check(
  "server refuses gaps with a resume position",
  routeSource.includes('"out_of_order"') && routeSource.includes("next: rendered + 1")
);
check(
  "counter advance is compare-and-set",
  routeSource.includes('.eq("rendered_pages", rendered)')
);

// Stale renders: a content change must reset the counter everywhere the hash
// is rewritten.
const processSource = readFileSync(join(here, "../src/lib/artifact-process.ts"), "utf8");
check(
  "every content_hash write resets rendered_pages",
  (processSource.match(/content_hash: contentHash,/g) ?? []).length ===
    (processSource.match(/rendered_pages: 0,/g) ?? []).length
);

console.log(fail ? `\n${fail} failing` : "\nAll checks passed");
process.exit(fail ? 1 : 0);
