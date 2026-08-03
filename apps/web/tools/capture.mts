/**
 * Review captured queries and promote the useful ones into the eval set.
 *
 * The point of capturing real questions is only realised when someone looks at
 * them, so this is the looking. It shows what was asked, what came back, and
 * how confident the pipeline was, ordered weakest first: a query the retrieval
 * nailed teaches the eval set nothing it already does not know, while one that
 * scraped in at 0.21 is either a corpus gap or a ranking bug and both are worth
 * a permanent test.
 *
 * Deliberately not automatic. Turning a captured query into a qrel requires
 * deciding which passage actually answers it, and that judgement is the entire
 * value of the eval set. A pipeline that labels its own test cases measures
 * whether it agrees with itself.
 *
 *   pnpm capture              review the queue
 *   pnpm capture --qrels      emit qrel stubs for the ones worth keeping
 */
import { unjudgedTraces } from "../src/lib/capture";

const asQrels = process.argv.includes("--qrels");

/** Below this the pipeline was guessing, which is what makes it interesting. */
const WEAK = 0.4;

const traces = await unjudgedTraces(60);

if (!traces.length) {
  console.log(
    "\n  No captured queries yet.\n\n" +
      "  Traces are written when a student searches through an assistant. If this\n" +
      "  is empty and Syla is in use, check that the tool boundary is still calling\n" +
      "  recordRetrievalAsync rather than that nobody asked anything.\n"
  );
  process.exit(0);
}

if (asQrels) {
  // Stubs, not finished qrels: `relevant` is left empty on purpose because
  // filling it in is the judgement this tool refuses to make.
  const stubs = traces
    .filter((t) => (t.topCosine ?? 0) < WEAK)
    .map((t, i) => ({
      id: `live-${String(i + 1).padStart(3, "0")}`,
      query: t.query,
      course: t.results[0]?.course ?? null,
      expectIntent: t.intent,
      relevant: [],
      _sawAtCapture: t.results.slice(0, 5).map((r) => ({
        artifact: r.artifact,
        page: r.page,
        score: r.score,
      })),
      _note: `top cosine ${t.topCosine ?? "none"} at capture. Judge these by reading, not by search.`,
    }));

  console.log(JSON.stringify({ questions: stubs }, null, 2));
  process.exit(0);
}

const weak = traces.filter((t) => (t.topCosine ?? 0) < WEAK);

console.log(`\n  ${traces.length} unjudged, ${weak.length} of them weak\n`);
console.log("  cosine  intent      query");
console.log("  " + "-".repeat(74));

for (const t of traces.slice(0, 30)) {
  const cos = t.topCosine === null ? "  --  " : t.topCosine.toFixed(3);
  const flag = (t.topCosine ?? 0) < WEAK ? "[33m" : "[32m";
  const query = t.query.length > 46 ? `${t.query.slice(0, 45)}…` : t.query;
  console.log(
    `  ${flag}${cos}[0m  ${(t.intent ?? "?").padEnd(10)}  ${query}`
  );
  const top = t.results[0];
  if (top) {
    console.log(
      `          └ ${top.artifact}${top.page ? ` p${top.page}` : ""} (${top.kind})`
    );
  } else {
    console.log("          └ nothing returned");
  }
}

// `floor` is not a degraded stage. It is retrieval deciding the corpus has no
// answer and declining to invent one, which is the behaviour that stops Syla
// bluffing. Counting it as breakage would flag every honest refusal.
const DECISIONS = new Set(["floor"]);
const errored = traces.filter((t) =>
  Object.keys((t.stats.stageErrors as Record<string, string>) ?? {}).some(
    (k) => !DECISIONS.has(k)
  )
);
if (errored.length) {
  console.log(
    `\n  [31m${errored.length} of these hit a degraded stage.[0m ` +
      "That is a ranking measured on a pipeline\n  that was not fully running, so judge them last."
  );
  for (const t of errored.slice(0, 3)) {
    console.log(`    ${t.query.slice(0, 50)} -> ${JSON.stringify(t.stats.stageErrors)}`);
  }
}

console.log(
  `\n  ${weak.length} weak ${weak.length === 1 ? "query is" : "queries are"} worth turning into ` +
    "eval cases. Run with --qrels to emit stubs.\n"
);
