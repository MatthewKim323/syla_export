/**
 * Metric self-checks.
 *
 * An eval harness that reports wrong numbers is worse than none, because it
 * launders a regression as a pass. These are hand-computed, not snapshots of
 * whatever the code happened to produce.
 */
import { auroc, averagePrecision, collapseByArtifact, dcg, gradeOf, idealGrades, ndcg, precisionAt, recall, reciprocalRank, redundancy, successAt } from "./metrics.ts";

let fail = 0;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
const check = (what: string, got: unknown, want: unknown) => {
  const ok = typeof got === "number" && typeof want === "number" ? near(got, want) : got === want;
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}  got=${got} want=${want}`);
};

const gold = [
  { artifact: "A.pdf", page: 5, grade: 3 },
  { artifact: "A.pdf", grade: 1 },
  { artifact: "B.pdf", grade: 2 },
];

// gradeOf: page-specific judgment beats the artifact-wide fallback
check("page match takes the specific grade", gradeOf({ artifactTitle: "A.pdf", page: 5, kind: "slides" }, gold), 3);
check("other page falls back to artifact grade", gradeOf({ artifactTitle: "A.pdf", page: 9, kind: "slides" }, gold), 1);
check("unjudged artifact is 0", gradeOf({ artifactTitle: "Z.pdf", page: 1, kind: "slides" }, gold), 0);

// idealGrades: one entry per artifact at its best grade
check("ideal is per-artifact best, sorted", JSON.stringify(idealGrades(gold)), JSON.stringify([3, 2]));

// dcg by hand: grades [3,2] -> (2^3-1)/log2(2) + (2^2-1)/log2(3) = 7 + 3/1.5849625 = 8.892789261
check("dcg matches hand calculation", dcg([3, 2], 10), 7 + 3 / Math.log2(3));

// A perfect ranking is exactly 1.0, and nothing can exceed it.
check("perfect ranking scores 1.0", ndcg([3, 2], gold, 10), 1);

// THE BUG THIS FILE EXISTS FOR: six chunks of the same correct lecture must
// not each collect that lecture's gain. Before collapsing, this returned 2.29.
const manyChunksOneArtifact = [
  { artifactTitle: "A.pdf", page: 5, kind: "slides" },
  { artifactTitle: "A.pdf", page: 6, kind: "slides" },
  { artifactTitle: "A.pdf", page: 7, kind: "slides" },
  { artifactTitle: "B.pdf", page: 1, kind: "slides" },
];
const collapsed = collapseByArtifact(manyChunksOneArtifact, gold);
check("collapse yields one row per artifact", collapsed.items.length, 2);
check("collapse keeps the best grade for the artifact", JSON.stringify(collapsed.grades), JSON.stringify([3, 2]));
const score = ndcg(collapsed.grades, gold, 10);
check("nDCG stays within [0,1] with repeated artifacts", score <= 1 && score >= 0, true);
check("and equals 1.0 here", score, 1);

// Order matters: the grade-2 artifact first should score below 1.0.
const flipped = collapseByArtifact([manyChunksOneArtifact[3], manyChunksOneArtifact[0]], gold);
const flippedScore = ndcg(flipped.grades, gold, 10);
check("worse ordering scores lower", flippedScore < 1, true);
check("worse ordering matches hand calculation", flippedScore, (3 + 7 / Math.log2(3)) / (7 + 3 / Math.log2(3)));

// recall is over distinct judged artifacts
check("recall finds both", recall(manyChunksOneArtifact, gold, 10), 1);
check("recall with one missing", recall([manyChunksOneArtifact[0]], gold, 10), 0.5);

check("MRR when first is relevant", reciprocalRank([3, 0]), 1);
check("MRR when third is relevant", reciprocalRank([0, 0, 2]), 1 / 3);
check("MRR when none relevant", reciprocalRank([0, 0, 0]), 0);
check("P@3 with two of three relevant", precisionAt([3, 0, 1], 3), 2 / 3);

// Empty and degenerate inputs must not throw or return NaN.
check("no results scores 0", ndcg([], gold, 10), 0);
check("no judgments scores 0", ndcg([3], [], 10), 0);

// --- averagePrecision, hand-computed ----------------------------------------
// Two relevant artifacts. Ranking [rel, junk, rel]: AP = (1/1 + 2/3) / 2.
check("AP hand calculation", averagePrecision([3, 0, 2], gold, 10), (1 + 2 / 3) / 2);
check("AP of a perfect ranking is 1", averagePrecision([3, 2], gold, 10), 1);
check("AP of nothing found is 0", averagePrecision([0, 0, 0], gold, 10), 0);
// Cap: three judged artifacts, k=1, first is relevant -> perfect at that depth.
const wideGold = [
  { artifact: "A.pdf", grade: 3 },
  { artifact: "B.pdf", grade: 2 },
  { artifact: "C.pdf", grade: 1 },
];
check("AP denominator caps at k", averagePrecision([3], wideGold, 1), 1);

// --- successAt --------------------------------------------------------------
check("success@1 hit", successAt([3, 0], 1), 1);
check("success@1 miss, success@3 hit", successAt([0, 0, 2], 1), 0);
check("that same ranking succeeds at 3", successAt([0, 0, 2], 3), 1);
check("empty ranking never succeeds", successAt([], 5), 0);

// --- auroc ------------------------------------------------------------------
check("perfectly separated scores 1", auroc([0.9, 0.8], [0.2, 0.1]), 1);
check("perfectly inverted scores 0", auroc([0.1], [0.9]), 0);
check("interleaved is a half", auroc([0.6, 0.2], [0.6, 0.2]), 0.5);
check("empty side is NaN, not a fake verdict", Number.isNaN(auroc([], [0.5])), true);

// --- redundancy -------------------------------------------------------------
const dupes = [
  { artifactTitle: "A.pdf", page: 1, kind: "slides" },
  { artifactTitle: "A.pdf", page: 2, kind: "slides" },
  { artifactTitle: "B.pdf", page: 1, kind: "slides" },
  { artifactTitle: "A.pdf", page: 3, kind: "slides" },
];
check("redundancy counts repeats past the first", redundancy(dupes, 10), 0.5);
check("all-distinct list has zero redundancy", redundancy(manyChunksOneArtifact.slice(2), 10), 0);
check("a single result cannot be redundant", redundancy(dupes.slice(0, 1), 10), 0);

console.log(fail ? `\n${fail} check(s) failed` : "\nall passed");
process.exit(fail ? 1 : 0);
