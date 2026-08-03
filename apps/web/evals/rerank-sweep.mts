/**
 * How much should the judge be trusted?
 *
 * The rerank stage blends a retrieval score against an LLM's relevance score.
 * The judge is the only nondeterministic stage in the pipeline, so its weight
 * decides not just quality but reproducibility: whatever share of the ranking
 * comes from the model is a share that can differ between two identical runs.
 *
 * This sweeps that weight and runs the whole question set several times at each
 * setting, because the thing being measured is partly variance and a single run
 * cannot see variance at all. Reports mean and spread of nDCG, plus how often a
 * forbidden result reached the top three, which is the failure a student would
 * actually notice.
 *
 * Deliberately spawns the real eval rather than reimplementing it. A sweep that
 * measures its own copy of the pipeline measures nothing.
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

const WEIGHTS = [0.65, 0.5, 0.35, 0.2];
const RUNS = Number(process.env.SWEEP_RUNS ?? 3);

interface Run {
  ndcg: number;
  recall: number;
  mrr: number;
  p3: number;
  violations: number;
  cost: number;
}

function once(weight: number): Run | null {
  const out = execFileSync(
    "npx",
    ["tsx", "--conditions=react-server", "--env-file=.env.local", join(here, "run.mts")],
    {
      cwd: join(here, ".."),
      encoding: "utf8",
      env: { ...process.env, SYLA_JUDGE_WEIGHT: String(weight) },
      maxBuffer: 32 * 1024 * 1024,
      // The eval exits non-zero on any regression against the baseline, which
      // is exactly what a sweep is trying to explore. Read the numbers anyway.
      stdio: ["ignore", "pipe", "ignore"],
    }
  ).toString();

  const num = (key: string): number => {
    const m = out.match(new RegExp(`^\\s*${key}\\s+([0-9.]+)`, "m"));
    return m?.[1] ? Number(m[1]) : NaN;
  };

  const ndcg = num("ndcg10");
  if (Number.isNaN(ndcg)) return null;
  return {
    ndcg,
    recall: num("recall10"),
    mrr: num("mrr"),
    p3: num("p3"),
    violations: num("forbiddenViolations"),
    cost: num("costUsdTotal"),
  };
}

function safeOnce(weight: number): Run | null {
  try {
    return once(weight);
  } catch (e) {
    // execFileSync throws on a non-zero exit, which the eval uses to signal a
    // regression. The output is still on the error object.
    const out = (e as { stdout?: Buffer }).stdout?.toString() ?? "";
    const num = (key: string): number => {
      const m = out.match(new RegExp(`^\\s*${key}\\s+([0-9.]+)`, "m"));
      return m?.[1] ? Number(m[1]) : NaN;
    };
    const ndcg = num("ndcg10");
    if (Number.isNaN(ndcg)) return null;
    return {
      ndcg,
      recall: num("recall10"),
      mrr: num("mrr"),
      p3: num("p3"),
      violations: num("forbiddenViolations"),
      cost: num("costUsdTotal"),
    };
  }
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

console.log(`sweeping judge weight over ${WEIGHTS.length} settings, ${RUNS} runs each\n`);
console.log("  weight   nDCG@10 (mean)   spread    recall    MRR      P@3      noise");
console.log("  ".padEnd(78, "-"));

let totalCost = 0;
const rows: { weight: number; ndcg: number; violations: number; spread: number }[] = [];

for (const weight of WEIGHTS) {
  const runs: Run[] = [];
  for (let i = 0; i < RUNS; i++) {
    const r = safeOnce(weight);
    if (r) runs.push(r);
  }
  if (!runs.length) {
    console.log(`  ${weight.toFixed(2)}     no usable runs`);
    continue;
  }

  const ndcgs = runs.map((r) => r.ndcg);
  const spread = Math.max(...ndcgs) - Math.min(...ndcgs);
  const violations = runs.reduce((a, r) => a + r.violations, 0);
  totalCost += runs.reduce((a, r) => a + r.cost, 0);
  rows.push({ weight, ndcg: mean(ndcgs), violations, spread });

  console.log(
    `  ${weight.toFixed(2)}     ${mean(ndcgs).toFixed(4)}           ` +
      `${spread.toFixed(4)}    ${mean(runs.map((r) => r.recall)).toFixed(4)}    ` +
      `${mean(runs.map((r) => r.mrr)).toFixed(4)}   ${mean(runs.map((r) => r.p3)).toFixed(4)}   ` +
      `${violations}/${runs.length} runs`
  );
}

console.log(`\n  swept for $${totalCost.toFixed(4)}\n`);

// The recommendation is stated rather than left to eyeballing, and it leads on
// noise: a ranking that is a little worse on average but never puts a past exam
// solution in front of a definitional question is the better product.
const clean = rows.filter((r) => r.violations === 0);
const best = (clean.length ? clean : rows).reduce((a, b) => (b.ndcg > a.ndcg ? b : a));
console.log(
  clean.length
    ? `  best setting with zero noise: weight ${best.weight} at nDCG ${best.ndcg.toFixed(4)} (spread ${best.spread.toFixed(4)})`
    : `  every setting leaked noise; least-bad is weight ${best.weight}`
);
