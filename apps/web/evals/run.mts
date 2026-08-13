/**
 * Retrieval eval harness.
 *
 * Runs every judged question against the real retrieval pipeline on the real
 * corpus, scores it, attributes each miss to the stage that lost it, and
 * compares the whole run against a committed baseline.
 *
 *   pnpm eval              score, print, compare to baseline
 *   pnpm eval --update     accept this run as the new baseline
 *   pnpm eval --only=<id>  one question, with full stage trace
 *   pnpm eval --verbose    stage trace for every failure
 *
 * Exits non-zero when a metric regresses beyond tolerance or any question
 * flips from finding its gold passage to not finding it, so it works as a
 * pre-deploy gate and not only as a report.
 *
 * WHY IT CALLS retrieve() DIRECTLY rather than going through MCP over HTTP:
 * the interesting failures are internal. Knowing that the gold passage was
 * ranked 14th after fusion and then dropped by dedup is a fix; knowing the
 * answer was wrong is not.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createAdminClient } from "../src/lib/supabase/admin.ts";
import { retrieve, type TracedCandidate } from "../src/lib/retrieval.ts";
import {
  collapseByArtifact,
  gradeOf,
  mean,
  ndcg,
  percentile,
  precisionAt,
  recall,
  reciprocalRank,
  type GoldEntry,
  type ResultItem,
} from "./metrics.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const K = 10;

/**
 * How far a metric may fall before the run fails. Absolute, not relative.
 *
 * Two tiers, because the metrics are not equally noisy and one number for both
 * would be wrong in both directions.
 *
 * The ranking metrics run through an LLM reranker. Measured across three
 * identical runs with no code change:
 *
 *   unseeded    nDCG spread 0.018   recall spread 0.034   P@3 spread 0.012
 *   seed fixed  nDCG spread 0.003   recall spread 0.017   P@3 spread 0.023
 *
 * So the seed was worth adding and did not make anything deterministic.
 * 0.03 clears the worst observed spread; anything tighter fails on noise, and
 * a gate that cries wolf gets switched off.
 *
 * The routing metrics come from classifyQuery, which is regular expressions
 * over the query string and nothing else. They are exactly reproducible, so
 * any movement at all is a real change and the tolerance is zero.
 */
const TOLERANCE_STOCHASTIC = 0.03;
const TOLERANCE_EXACT = 0;

const DETERMINISTIC = new Set([
  "intentAccuracy",
  "examPrepAccuracy",
  "authorityAccuracy",
  "emptyCorrectness",
]);

interface Question {
  id: string;
  query: string;
  course?: string;
  expectIntent: "material" | "structured" | "mixed";
  expectExamPrep?: boolean;
  expectAuthority?: "off" | "on" | "strong";
  expectEmpty?: boolean;
  relevant: GoldEntry[];
  /**
   * Judgments over an equivalence class, expanded against the corpus at load.
   *
   * Some questions have a class of acceptable answers too large to enumerate:
   * every past Midterm 1 paper is practice material for midterm 1, and there
   * are forty of them. Writing them out by hand guarantees the list goes stale
   * the next time the student syncs, and leaving them unjudged scores a correct
   * answer as noise, which is exactly how this eval first misread its own
   * results.
   */
  relevantPatterns?: { pattern: string; grade: number; why?: string }[];
  forbidden?: { kind: string; rank: number; why?: string }[];
  note?: string;
}

const args = process.argv.slice(2);
const flag = (name: string) => args.some((a) => a === `--${name}`);
const value = (name: string) =>
  args.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");

const UPDATE = flag("update");
const VERBOSE = flag("verbose");
const ONLY = value("only");

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;
const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;

const qrels = JSON.parse(readFileSync(join(HERE, "qrels.json"), "utf8"));

/**
 * `qrels.json` names generic courses and generic filenames on purpose.
 *
 * The judgments were measured against one real account, so the obvious thing is
 * to write that account's Canvas codes and its actual PDF filenames into the
 * file. That commits a specific student's timetable and reading list to the
 * repository, which is a privacy leak and an attribution one, and neither is
 * worth a fixture label.
 *
 * `EVAL_ALIASES` closes the gap: a JSON object mapping each generic string in
 * the file to the real string in the database, read from a gitignored
 * `.env.local`. Substitution happens here, once, before anything downstream
 * sees a question, so course resolution, the corpus validation below, and every
 * metric behave exactly as they did when the names were hardcoded.
 *
 * With no alias set the file is used literally, so anyone can run this against
 * their own account by naming their courses to match, and nobody has to hold a
 * stranger's schedule to do it.
 */
const EVAL_ALIASES: Record<string, string> = (() => {
  const raw = process.env.EVAL_ALIASES;
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    console.error(yellow("EVAL_ALIASES is not valid JSON; using qrels.json literally"));
    return {};
  }
})();

const ALIAS_RULES = Object.entries(EVAL_ALIASES).map(([generic, real]) => ({
  // Case-insensitive: the same course appears as "ECON 101" in a scope field
  // and as "econ 101" inside a question a student would actually type.
  find: new RegExp(generic.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
  real,
}));

const unalias = (s: string): string =>
  ALIAS_RULES.reduce((out, r) => out.replace(r.find, r.real), s);

if (ALIAS_RULES.length) {
  for (const q of qrels.questions as Question[]) {
    q.query = unalias(q.query);
    if (q.course) q.course = unalias(q.course);
    for (const g of q.relevant) g.artifact = unalias(g.artifact);
    for (const p of q.relevantPatterns ?? []) p.pattern = unalias(p.pattern);
  }
}

const questions: Question[] = qrels.questions.filter((q: Question) => !ONLY || q.id === ONLY);
if (!questions.length) {
  console.error(`no question matches --only=${ONLY}`);
  process.exit(2);
}

const admin = createAdminClient();

// --- corpus resolution -------------------------------------------------------
// The eval runs against whichever account actually holds the indexed corpus.
// Hardcoding a user id would break the moment this runs anywhere else.
const { data: owner } = await admin
  .from("chunks")
  .select("user_id")
  .limit(1)
  .single();
if (!owner) {
  console.error("no indexed chunks: nothing to evaluate");
  process.exit(2);
}
const userId = owner.user_id as string;

const { data: courseRows } = await admin
  .from("courses")
  .select("id, code")
  .eq("user_id", userId);

/**
 * Resolve "ECON 101" against the stored code "ECON 101 S26".
 *
 * Canvas codes carry the term, so an exact match would pin every judgment to
 * one quarter and the whole file would need rewriting each term. Matching on
 * the stable prefix keeps the questions durable across re-syncs.
 */
function resolveCourse(code: string): string | undefined {
  const rows = courseRows ?? [];
  const exact = rows.find((c) => c.code === code);
  if (exact) return exact.id as string;
  const prefixed = rows.filter((c) => (c.code as string)?.startsWith(code));
  if (prefixed.length === 1) return prefixed[0].id as string;
  return undefined;
}
const courseIdByCode = new Map<string, string>();
for (const q of qrels.questions as Question[]) {
  if (q.course && !courseIdByCode.has(q.course)) {
    const id = resolveCourse(q.course);
    if (id) courseIdByCode.set(q.course, id);
  }
}

/**
 * Validate the judgments against the corpus before scoring anything.
 *
 * A mistyped gold title is invisible in the results: the artifact simply never
 * matches, the question scores zero, and it reads as a retrieval failure. This
 * has to be a hard error, because a silently unreachable label makes every
 * number downstream a lie.
 */
const { data: allTitles } = await admin.from("artifacts").select("title").eq("user_id", userId);
const titles = new Set((allTitles ?? []).map((a) => a.title as string));
const badLabels: string[] = [];
for (const q of qrels.questions as Question[]) {
  for (const g of q.relevant) {
    if (!titles.has(g.artifact)) badLabels.push(`${q.id}: "${g.artifact}"`);
  }
  if (q.course && !courseIdByCode.has(q.course)) badLabels.push(`${q.id}: course "${q.course}"`);
}
// Expand pattern judgments into concrete ones, so everything downstream sees a
// single flat list and the metrics need no special case.
for (const q of qrels.questions as Question[]) {
  for (const p of q.relevantPatterns ?? []) {
    const re = new RegExp(p.pattern);
    const matched = [...titles].filter((t) => re.test(t));
    if (!matched.length) {
      badLabels.push(`${q.id}: pattern /${p.pattern}/ matches nothing`);
      continue;
    }
    for (const t of matched) {
      // An explicit judgment always wins over a pattern.
      if (q.relevant.some((g) => g.artifact === t && g.page == null)) continue;
      q.relevant.push({ artifact: t, grade: p.grade, why: p.why ?? `matches /${p.pattern}/` });
    }
  }
}

if (badLabels.length) {
  console.error(red(`\n${badLabels.length} judgment(s) reference things not in the corpus:\n`));
  for (const b of badLabels) console.error(`  ${b}`);
  console.error(dim("\nFix qrels.json. Unreachable labels silently depress every metric.\n"));
  process.exit(2);
}

// --- run ---------------------------------------------------------------------
interface Row {
  id: string;
  ndcg: number;
  recall: number;
  mrr: number;
  p3: number;
  intentOk: boolean;
  examPrepOk: boolean;
  authorityOk: boolean;
  emptyOk: boolean;
  forbiddenViolations: string[];
  returned: number;
  topCosine?: number;
  latencyMs: number;
  costUsd: number;
  lostAtStage?: string;
  detail: string[];
}

/**
 * Find the last stage at which a gold passage was still present.
 *
 * The stage after that is the one that dropped it, which turns "this question
 * scores badly" into "dedup dropped it" or "it was never retrieved at all".
 */
function attributeLoss(
  trace: Record<string, TracedCandidate[]> | undefined,
  gold: GoldEntry[]
): { lostAt: string; bestRank: number } | null {
  if (!trace) return null;
  const ORDER = ["keyword", "vector", "fused", "rescored", "boosted", "reranked", "deduped"];
  const present = (list: TracedCandidate[] | undefined) => {
    if (!list) return -1;
    const i = list.findIndex(
      (c) =>
        gold.some(
          (g) => g.grade > 0 && g.artifact === c.artifactTitle && (g.page == null || g.page === c.page)
        )
    );
    return i;
  };

  let lastSeen: string | null = null;
  let bestRank = -1;
  for (const stage of ORDER) {
    if (!(stage in trace)) continue;
    const rank = present(trace[stage]);
    if (rank >= 0) {
      lastSeen = stage;
      bestRank = rank;
    } else if (lastSeen) {
      return { lostAt: stage, bestRank };
    }
  }
  if (!lastSeen) return { lostAt: "never retrieved", bestRank: -1 };
  return null;
}

const rows: Row[] = [];
let totalCost = 0;

for (const q of questions) {
  const courseIds = q.course ? [courseIdByCode.get(q.course)!] : null;
  const outcome = await retrieve({
    userId,
    query: q.query,
    courseIds,
    limit: K,
    trace: true,
  });

  const items: ResultItem[] = outcome.passages.map((p) => ({
    artifactTitle: p.citation.artifact,
    page: p.citation.page,
    kind: p.citation.kind,
  }));
  // Scored at artifact granularity. See collapseByArtifact: chunks are the
  // retrieval unit, sources are the judgment unit, and mixing them makes nDCG
  // exceed 1.0.
  const collapsed = collapseByArtifact(items, q.relevant);
  const grades = collapsed.grades;

  const detail: string[] = [];
  const forbiddenViolations: string[] = [];
  for (const f of q.forbidden ?? []) {
    const offenders = items
      .slice(0, f.rank)
      .filter((it) => it.kind === f.kind && gradeOf(it, q.relevant) === 0);
    for (const o of offenders) {
      forbiddenViolations.push(`${f.kind} "${o.artifactTitle}" in top ${f.rank}`);
    }
  }

  const cost = outcome.debug.rerankCostUsd ?? 0;
  totalCost += cost;

  const emptyOk = q.expectEmpty ? items.length === 0 : items.length > 0;

  // Scored questions only. An expect-empty question has no ranking to judge,
  // and folding a forced 0 or 1 into the mean would drown the signal from the
  // questions that do have gold.
  const scored = !q.expectEmpty && q.relevant.length > 0;

  const row: Row = {
    id: q.id,
    ndcg: scored ? ndcg(grades, q.relevant, K) : NaN,
    recall: scored ? recall(items, q.relevant, K) : NaN,
    mrr: scored ? reciprocalRank(grades) : NaN,
    p3: scored ? precisionAt(grades, 3) : NaN,
    intentOk: outcome.debug.intent.intent === q.expectIntent,
    examPrepOk: q.expectExamPrep == null || outcome.debug.intent.examPrep === q.expectExamPrep,
    authorityOk: q.expectAuthority == null || outcome.debug.intent.authority === q.expectAuthority,
    emptyOk,
    forbiddenViolations,
    returned: items.length,
    topCosine: outcome.debug.topCosine,
    latencyMs: outcome.debug.latencyMs,
    costUsd: cost,
    detail,
  };

  if (scored && row.recall < 1) {
    const loss = attributeLoss(outcome.debug.trace, q.relevant);
    if (loss) {
      row.lostAtStage = loss.lostAt;
      detail.push(
        loss.bestRank >= 0
          ? `gold reached rank ${loss.bestRank + 1} then was dropped by ${loss.lostAt}`
          : `gold never entered the candidate set`
      );
    }
  }

  if (!row.intentOk) {
    detail.push(
      `intent ${outcome.debug.intent.intent}, expected ${q.expectIntent}` +
        (Object.keys(outcome.debug.stageErrors).length
          ? ` | ${JSON.stringify(outcome.debug.stageErrors)}`
          : "")
    );
  }
  if (!row.emptyOk) {
    detail.push(
      q.expectEmpty
        ? `returned ${items.length} passages, expected none (top cosine ${row.topCosine ?? "?"})`
        : `returned nothing (${JSON.stringify(outcome.debug.stageErrors)})`
    );
  }

  if ((VERBOSE && (!row.emptyOk || !row.intentOk || (scored && row.recall < 1))) || ONLY) {
    for (const [stage, list] of Object.entries(outcome.debug.trace ?? {})) {
      detail.push(
        dim(
          `  ${stage.padEnd(9)} ${list
            .slice(0, 5)
            .map((c) => `${c.artifactTitle.slice(0, 26)}${c.page ? `p${c.page}` : ""}`)
            .join(" | ")}`
        )
      );
    }
  }

  rows.push(row);

  const s = scored ? row.ndcg : NaN;
  const mark = !row.emptyOk || !row.intentOk || forbiddenViolations.length
    ? red("FAIL")
    : scored && s < 0.5
      ? yellow("weak")
      : green(" ok ");
  console.log(
    `${mark} ${q.id.padEnd(30)} ${
      scored
        ? `nDCG ${s.toFixed(3)}  R ${row.recall.toFixed(2)}  MRR ${row.mrr.toFixed(2)}  P@3 ${row.p3.toFixed(2)}`
        : dim("(unscored)".padEnd(43))
    }  ${String(row.latencyMs).padStart(5)}ms`
  );
  for (const d of detail) console.log(`       ${d}`);
  for (const v of forbiddenViolations) console.log(`       ${red("noise:")} ${v}`);
}

// --- aggregate ---------------------------------------------------------------
const scoredRows = rows.filter((r) => !Number.isNaN(r.ndcg));
const summary = {
  questions: rows.length,
  scored: scoredRows.length,
  ndcg10: Number(mean(scoredRows.map((r) => r.ndcg)).toFixed(4)),
  recall10: Number(mean(scoredRows.map((r) => r.recall)).toFixed(4)),
  mrr: Number(mean(scoredRows.map((r) => r.mrr)).toFixed(4)),
  p3: Number(mean(scoredRows.map((r) => r.p3)).toFixed(4)),
  intentAccuracy: Number((rows.filter((r) => r.intentOk).length / rows.length).toFixed(4)),
  examPrepAccuracy: Number((rows.filter((r) => r.examPrepOk).length / rows.length).toFixed(4)),
  authorityAccuracy: Number((rows.filter((r) => r.authorityOk).length / rows.length).toFixed(4)),
  emptyCorrectness: Number((rows.filter((r) => r.emptyOk).length / rows.length).toFixed(4)),
  forbiddenViolations: rows.reduce((n, r) => n + r.forbiddenViolations.length, 0),
  latencyP50: percentile(rows.map((r) => r.latencyMs), 50),
  latencyP95: percentile(rows.map((r) => r.latencyMs), 95),
  costUsdTotal: Number(totalCost.toFixed(5)),
  costUsdPerQuery: Number((totalCost / rows.length).toFixed(6)),
};

console.log(`\n${bold("═".repeat(64))}`);
for (const [k, v] of Object.entries(summary)) {
  console.log(`  ${k.padEnd(22)} ${typeof v === "number" ? v : v}`);
}

const perQuestion = Object.fromEntries(
  rows.map((r) => [r.id, { ndcg: Number.isNaN(r.ndcg) ? null : Number(r.ndcg.toFixed(4)), recall: Number.isNaN(r.recall) ? null : Number(r.recall.toFixed(4)), emptyOk: r.emptyOk, intentOk: r.intentOk }])
);

// --- baseline comparison -----------------------------------------------------
const baselinePath = join(HERE, "baseline.json");
if (UPDATE) {
  writeFileSync(
    baselinePath,
    JSON.stringify({ recordedAt: new Date().toISOString(), summary, perQuestion }, null, 2) + "\n"
  );
  console.log(green(`\nbaseline updated (${rows.length} questions)`));
  process.exit(0);
}

let baseline: {
  recordedAt?: string;
  summary: typeof summary;
  perQuestion: typeof perQuestion;
} | null = null;
try {
  baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
} catch {
  console.log(yellow("\nno baseline yet. run with --update to record one."));
  process.exit(0);
}
if (!baseline) {
  throw new Error("Baseline is empty. Run with --update to record one.");
}

if (ONLY) process.exit(0);

const regressions: string[] = [];
const GATED = [
  "ndcg10",
  "recall10",
  "mrr",
  "p3",
  "intentAccuracy",
  "examPrepAccuracy",
  "authorityAccuracy",
  "emptyCorrectness",
] as const;

console.log(
  `\n${bold("vs baseline")} ${dim(`(recorded ${baseline.recordedAt ?? "unknown"})`)}`
);
for (const k of GATED) {
  const now = summary[k];
  const was = baseline.summary[k];
  const delta = now - was;
  const tolerance = DETERMINISTIC.has(k) ? TOLERANCE_EXACT : TOLERANCE_STOCHASTIC;
  const sign = delta > 0 ? "+" : "";
  const line = `  ${k.padEnd(22)} ${was.toFixed(4)} -> ${now.toFixed(4)}  ${sign}${delta.toFixed(4)}${
    DETERMINISTIC.has(k) ? dim("  exact") : ""
  }`;
  if (delta < -tolerance) {
    console.log(red(line));
    regressions.push(`${k} fell ${Math.abs(delta).toFixed(4)} (tolerance ${tolerance})`);
  } else if (delta > tolerance) {
    console.log(green(line));
  } else {
    console.log(dim(line));
  }
}

if (summary.forbiddenViolations > baseline.summary.forbiddenViolations) {
  regressions.push(
    `noise: ${baseline.summary.forbiddenViolations} -> ${summary.forbiddenViolations} forbidden results`
  );
}

// Per-question flips matter even when the mean holds. An average that stays
// flat while one question breaks and another improves is still a regression
// for the student whose question broke.
for (const [id, now] of Object.entries(perQuestion)) {
  const was = baseline.perQuestion[id];
  if (!was) continue;
  if (was.recall != null && now.recall != null && was.recall > 0 && now.recall === 0) {
    regressions.push(`${id}: found its gold passage before, now finds nothing`);
  }
  if (was.emptyOk && !now.emptyOk) regressions.push(`${id}: empty-handling broke`);
  if (was.intentOk && !now.intentOk) regressions.push(`${id}: routed to the wrong intent`);
}

if (regressions.length) {
  console.log(red(`\n${regressions.length} REGRESSION(S)`));
  for (const r of regressions) console.log(red(`  ${r}`));
  process.exit(1);
}
console.log(green("\nno regressions"));
