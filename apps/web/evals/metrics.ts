/**
 * Retrieval metrics.
 *
 * Separated from the runner so they can be reasoned about and tested without a
 * database. Every one of these is standard IR; the only Syla-specific choices
 * are documented where they occur.
 */

export interface GoldEntry {
  artifact: string;
  page?: number;
  grade: number;
  why?: string;
}

export interface ResultItem {
  artifactTitle: string;
  page: number | null;
  kind: string;
}

/**
 * Grade a returned passage against the judgments.
 *
 * Matching is by artifact title, and by page when the judgment names one. Chunk
 * ids would be exact but do not survive a chunker change, which is precisely
 * when an eval is most needed.
 *
 * Takes the maximum over matching entries, so a specific page judgment
 * outranks a whole-artifact fallback rather than being averaged away.
 */
export function gradeOf(item: ResultItem, gold: GoldEntry[]): number {
  let best = 0;
  for (const g of gold) {
    if (g.artifact !== item.artifactTitle) continue;
    if (g.page != null && g.page !== item.page) continue;
    best = Math.max(best, g.grade);
  }
  return best;
}

/** Standard exponential gain. Rewards putting a grade-3 above a grade-1. */
const gain = (grade: number) => 2 ** grade - 1;

export function dcg(grades: number[], k: number): number {
  return grades
    .slice(0, k)
    .reduce((sum, g, i) => sum + gain(g) / Math.log2(i + 2), 0);
}

/**
 * Collapse a passage list to one entry per artifact, keeping the best grade.
 *
 * Retrieval returns chunks; the judgments are about sources. Scoring chunks
 * directly against source-level judgments produces nDCG above 1.0, because six
 * chunks of the same correct lecture each collect that lecture's full gain
 * while the ideal ranking counts it once. That is not a near miss in the
 * metric, it is the wrong unit.
 *
 * Collapsing also matches what the student judges: whether Syla surfaced the
 * right documents, best passage first. Page-level judgments still do their
 * work, because returning page 16 of the regularization lecture earns grade 3
 * where returning only page 42 earns 1.
 *
 * First occurrence sets the position, the best matching chunk sets the grade.
 */
export function collapseByArtifact(
  items: ResultItem[],
  gold: GoldEntry[]
): { items: ResultItem[]; grades: number[] } {
  const order: string[] = [];
  const best = new Map<string, { item: ResultItem; grade: number }>();
  for (const it of items) {
    const grade = gradeOf(it, gold);
    const seen = best.get(it.artifactTitle);
    if (!seen) {
      order.push(it.artifactTitle);
      best.set(it.artifactTitle, { item: it, grade });
    } else if (grade > seen.grade) {
      best.set(it.artifactTitle, { item: it, grade });
    }
  }
  return {
    items: order.map((t) => best.get(t)!.item),
    grades: order.map((t) => best.get(t)!.grade),
  };
}

/** The best achievable ranking: each judged artifact once, at its best grade. */
export function idealGrades(gold: GoldEntry[]): number[] {
  const best = new Map<string, number>();
  for (const g of gold) {
    best.set(g.artifact, Math.max(best.get(g.artifact) ?? 0, g.grade));
  }
  return [...best.values()].filter((g) => g > 0).sort((a, b) => b - a);
}

/**
 * nDCG@k over artifacts. Bounded in [0,1] by construction, because the ideal
 * ranking is drawn from the same unit as the observed one.
 */
export function ndcg(grades: number[], gold: GoldEntry[], k: number): number {
  const idcg = dcg(idealGrades(gold), k);
  if (idcg === 0) return 0;
  return dcg(grades, k) / idcg;
}

/**
 * Fraction of judged artifacts that appear anywhere in the top k.
 *
 * The denominator is capped at k, which matters once a question has an
 * equivalence class larger than the result list. "Give me practice problems for
 * midterm 1" has forty acceptable past papers; showing ten good ones is a
 * perfect answer, and dividing by forty would score it 0.25 and call a correct
 * result a failure. This measures achievable recall: of the sources you could
 * have shown in the space available, how many were relevant ones.
 */
export function recall(items: ResultItem[], gold: GoldEntry[], k: number): number {
  const wanted = new Set(gold.filter((g) => g.grade > 0).map((g) => g.artifact));
  if (!wanted.size) return 1;
  const found = new Set(
    items
      .slice(0, k)
      .filter((it) => gold.some((g) => g.artifact === it.artifactTitle && g.grade > 0))
      .map((it) => it.artifactTitle)
  );
  return found.size / Math.min(wanted.size, k);
}

/** Reciprocal rank of the first relevant result. 0 when none is found. */
export function reciprocalRank(grades: number[]): number {
  const i = grades.findIndex((g) => g > 0);
  return i === -1 ? 0 : 1 / (i + 1);
}

export function precisionAt(grades: number[], k: number): number {
  const top = grades.slice(0, k);
  if (!top.length) return 0;
  return top.filter((g) => g > 0).length / top.length;
}

export function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

export function percentile(xs: number[], p: number): number {
  if (!xs.length) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  const i = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[i];
}
