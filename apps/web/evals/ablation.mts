/**
 * Ablation study: what each retrieval stage is actually worth.
 *
 * Runs the full judged question set once per configuration, with one stage
 * switched off at a time, and reports every metric against the intact
 * pipeline. This is the difference between a pipeline that is believed to work
 * and one that is known to: a stage whose removal moves nothing is dead
 * weight, and a stage whose removal craters a metric is load-bearing in
 * exactly the direction the number says.
 *
 * The interesting readings are not only the ranking ones. Ablating `vector`
 * takes the embedding away from the relevance floor, so emptyCorrectness is
 * expected to collapse: that collapse is the measured value of semantic
 * refusal, not an error in the study.
 *
 *   pnpm eval:ablation                    all configurations (~15 min, ~$0.25)
 *   ABLATION_CONFIGS=full,no-rerank pnpm eval:ablation
 *
 * Spawns the real eval per configuration rather than reimplementing it: a
 * sweep that measures its own copy of the pipeline measures nothing.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

interface Config {
  name: string;
  ablate: string;
  expects: string;
}

const CONFIGS: Config[] = [
  { name: "full", ablate: "", expects: "the baseline every row below is judged against" },
  { name: "no-rerank", ablate: "rerank", expects: "ranking softens; cost per query drops to embedding only" },
  { name: "keyword-only", ablate: "vector", expects: "no semantics: paraphrases break, floor cannot refuse" },
  { name: "vector-only", ablate: "keyword", expects: "exact phrases and codes weaken; fusion loses its anchor" },
  { name: "no-rescore", ablate: "rescore", expects: "keyword-first winners keep rank without a semantic check" },
  { name: "no-boosts", ablate: "authority,recency", expects: "policy questions lose the syllabus; noise rises" },
  { name: "no-floor", ablate: "floor,passage-floor", expects: "out-of-scope questions return confident junk" },
  { name: "no-expand", ablate: "expand", expects: "the weak-cosine tail loses its second phrasing" },
];

const only = (process.env.ABLATION_CONFIGS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const configs = only.length ? CONFIGS.filter((c) => only.includes(c.name)) : CONFIGS;

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;

const outDir = mkdtempSync(join(tmpdir(), "syla-ablation-"));

interface Report {
  summary: Record<string, number>;
  calibration: { aurocFloor: number };
}

const reports = new Map<string, Report>();

for (const config of configs) {
  const reportPath = join(outDir, `${config.name}.json`);
  process.stdout.write(`${config.name.padEnd(14)} ${dim(config.expects)}\n`);
  try {
    execFileSync(
      "npx",
      [
        "tsx",
        "--conditions=react-server",
        "--env-file=.env.local",
        join(here, "run.mts"),
        "--no-gate",
        `--report=${reportPath}`,
      ],
      {
        cwd: join(here, ".."),
        env: { ...process.env, SYLA_RETRIEVAL_ABLATE: config.ablate },
        maxBuffer: 64 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
      }
    );
  } catch {
    // run.mts exits non-zero on hard errors even with --no-gate (bad labels,
    // no corpus). If the report was written anyway, the run itself succeeded.
  }
  try {
    reports.set(config.name, JSON.parse(readFileSync(reportPath, "utf8")));
  } catch {
    console.error(red(`  ${config.name}: no report produced, skipping`));
  }
}

const full = reports.get("full");
if (!full) {
  console.error(red("the full configuration did not run; nothing to compare against"));
  process.exit(1);
}

const METRICS = [
  ["ndcg10", "nDCG@10"],
  ["recall10", "R@10"],
  ["mrr", "MRR"],
  ["map10", "MAP@10"],
  ["success3", "S@3"],
  ["paraphraseConsistency", "para"],
  ["emptyCorrectness", "empty"],
  ["forbiddenViolations", "noise"],
  ["latencyP50", "p50ms"],
  ["costUsdPerQuery", "$/q"],
] as const;

console.log(`\n${bold("═".repeat(100))}`);
console.log(
  bold(
    "config".padEnd(14) +
      METRICS.map(([, label]) => label.padStart(9)).join("")
  )
);

for (const config of configs) {
  const r = reports.get(config.name);
  if (!r) continue;
  let line = config.name.padEnd(14);
  for (const [key] of METRICS) {
    const now = r.summary[key];
    const base = full.summary[key];
    const cell =
      key === "forbiddenViolations"
        ? String(now)
        : key === "latencyP50"
          ? String(Math.round(now))
          : key === "costUsdPerQuery"
            ? now.toFixed(5)
            : now.toFixed(3);
    // Color by direction relative to the full pipeline: red where quality
    // fell, green where it somehow rose, which would itself be a finding.
    const better = key === "forbiddenViolations" || key === "latencyP50" || key === "costUsdPerQuery"
      ? now < base
      : now > base;
    const worse = key === "forbiddenViolations" || key === "latencyP50" || key === "costUsdPerQuery"
      ? now > base
      : now < base;
    const painted =
      config.name === "full" ? cell : worse ? red(cell) : better ? green(cell) : dim(cell);
    line += painted.padStart(9 + (painted.length - cell.length));
  }
  console.log(line);
}

console.log(dim(`\nreports: ${outDir}`));
