import type { ArtifactKind } from "./syla";

/**
 * Ranking.
 *
 * Ported from gbrain's retrieval stack and retargeted at the academic domain.
 * Everything here is a pure function over candidate rows, so the constants can
 * be tuned against the eval harness rather than argued about.
 *
 * Order matters and is documented at each stage. See docs/RETRIEVAL.md.
 */

export interface Candidate {
  chunkId: string;
  artifactId: string;
  courseId: string;
  text: string;
  page: number | null;
  section: string | null;
  artifactTitle: string;
  kind: ArtifactKind;
  sourceUrl: string | null;
  effectiveDate: string | null;
  courseCode: string | null;
  mathScore: number;
  score: number;
}

// ---------------------------------------------------------------------------
// 1. fusion
// ---------------------------------------------------------------------------

export const RRF_K = 60;

/**
 * Reciprocal rank fusion.
 *
 * Combines ranked lists without needing their scores to be comparable, which
 * matters because ts_rank and cosine similarity live on entirely different
 * scales. A chunk appearing in several lists accumulates.
 *
 * Scores are normalized to 0..1 against the observed maximum so later
 * multiplicative boosts behave predictably.
 */
export function rrfFusion(lists: Candidate[][], k: number = RRF_K): Candidate[] {
  const scores = new Map<string, { candidate: Candidate; score: number }>();

  for (const list of lists) {
    list.forEach((candidate, rank) => {
      const existing = scores.get(candidate.chunkId);
      const contribution = 1 / (k + rank);
      if (existing) existing.score += contribution;
      else scores.set(candidate.chunkId, { candidate, score: contribution });
    });
  }

  const entries = [...scores.values()];
  if (!entries.length) return [];

  const max = Math.max(...entries.map((e) => e.score));
  return entries
    .map((e) => ({ ...e.candidate, score: max > 0 ? e.score / max : 0 }))
    .sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------------------
// 2. cosine re-score
// ---------------------------------------------------------------------------

export const RRF_WEIGHT = 0.7;
export const COSINE_WEIGHT = 0.3;

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Blend fused rank with true query-chunk cosine.
 *
 * The value is subtle: a chunk that entered only through keyword search never
 * had a cosine computed. This gives it one, so lexical winners get semantically
 * validated or demoted. That two-way check is where much of the quality lives,
 * and it costs one extra fetch of the candidate vectors.
 */
export function cosineReScore(
  candidates: Candidate[],
  queryEmbedding: number[],
  embeddingByChunkId: Map<string, number[]>
): Candidate[] {
  const maxRrf = Math.max(...candidates.map((c) => c.score), 0);

  return candidates
    .map((c) => {
      const embedding = embeddingByChunkId.get(c.chunkId);
      if (!embedding) return c;
      const normalizedRrf = maxRrf > 0 ? c.score / maxRrf : 0;
      const cosine = cosineSimilarity(queryEmbedding, embedding);
      return { ...c, score: RRF_WEIGHT * normalizedRrf + COSINE_WEIGHT * cosine };
    })
    .sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------------------
// 3. authority
// ---------------------------------------------------------------------------

/**
 * Not all course material is equally authoritative.
 *
 * gbrain boosts by slug prefix; our equivalent axis is who wrote the document.
 * Student-authored notes sit below every instructor source on purpose: if a
 * student's notes contradict the professor's slides, the slides win, because
 * the student is asking precisely because they are unsure.
 */
export const AUTHORITY: Record<ArtifactKind, number> = {
  syllabus: 1.5, // the authoritative statement of how the course works
  rubric: 1.45, // decides grades, so it decides answers
  assignment: 1.35,
  slides: 1.3, // the professor's own framing and terminology
  announcement: 1.25, // often overrides everything else, and recently
  page: 1.1,
  reading: 1.0, // authoritative on content, not on this course
  transcript: 0.95, // high recall, low precision, verbose
  note: 0.85, // student-authored, may be wrong
  other: 0.8,
};

export function applyAuthority(candidates: Candidate[]): Candidate[] {
  return candidates.map((c) => ({ ...c, score: c.score * (AUTHORITY[c.kind] ?? 1) }));
}

// ---------------------------------------------------------------------------
// 4. recency
// ---------------------------------------------------------------------------

/**
 * Hyperbolic decay, per artifact kind.
 *
 * Hyperbolic rather than exponential so old material fades without ever being
 * erased. A course has a hard time horizon of one term, which makes these
 * half-lives much shorter than a general knowledge base would use.
 *
 * Syllabus and rubric are evergreen deliberately: they are equally true in week
 * 1 and week 10, and decaying them would be actively wrong.
 */
export interface Decay {
  halflifeDays: number;
  coefficient: number;
}

export const RECENCY: Record<ArtifactKind, Decay> = {
  announcement: { halflifeDays: 7, coefficient: 1.5 }, // "the professor changed something"
  assignment: { halflifeDays: 21, coefficient: 1.0 },
  slides: { halflifeDays: 45, coefficient: 0.7 },
  transcript: { halflifeDays: 45, coefficient: 0.7 },
  note: { halflifeDays: 30, coefficient: 0.6 },
  page: { halflifeDays: 60, coefficient: 0.5 },
  reading: { halflifeDays: 90, coefficient: 0.4 },
  other: { halflifeDays: 90, coefficient: 0.4 },
  syllabus: { halflifeDays: 0, coefficient: 0 }, // evergreen
  rubric: { halflifeDays: 0, coefficient: 0 }, // evergreen
};

export function applyRecency(
  candidates: Candidate[],
  strength: "off" | "on" | "strong" = "on",
  now: number = Date.now()
): Candidate[] {
  if (strength === "off") return candidates;
  const multiplier = strength === "strong" ? 1.5 : 1;

  return candidates.map((c) => {
    const decay = RECENCY[c.kind];
    if (!decay || decay.halflifeDays === 0 || !c.effectiveDate) return c;

    const days = Math.max(0, (now - new Date(c.effectiveDate).getTime()) / 86_400_000);
    const h = decay.halflifeDays;
    const factor = 1 + multiplier * (decay.coefficient * (h / (h + days)));
    return { ...c, score: c.score * factor };
  });
}

// ---------------------------------------------------------------------------
// 5. dedup
// ---------------------------------------------------------------------------

export const MAX_PER_ARTIFACT = 3;
export const JACCARD_THRESHOLD = 0.85;
export const MAX_KIND_RATIO = 0.6;

function jaccard(a: string, b: string): number {
  const setA = new Set(a.toLowerCase().split(/\s+/).filter(Boolean));
  const setB = new Set(b.toLowerCase().split(/\s+/).filter(Boolean));
  if (!setA.size || !setB.size) return 0;
  let intersection = 0;
  for (const token of setA) if (setB.has(token)) intersection++;
  return intersection / (setA.size + setB.size - intersection);
}

/**
 * Four layers, in order.
 *
 * Runs after ranking so the boosted order decides which chunks survive.
 */
export function dedup(candidates: Candidate[], limit: number): Candidate[] {
  // 1. Per-artifact cap, so one dense PDF cannot own the whole answer.
  const perArtifact = new Map<string, number>();
  let kept = candidates.filter((c) => {
    const n = perArtifact.get(c.artifactId) ?? 0;
    if (n >= MAX_PER_ARTIFACT) return false;
    perArtifact.set(c.artifactId, n + 1);
    return true;
  });

  // 2. Near-duplicate text. Matters more here than in a general corpus: slide
  //    decks restate their own content constantly across a term.
  const unique: Candidate[] = [];
  for (const c of kept) {
    if (!unique.some((u) => jaccard(u.text, c.text) > JACCARD_THRESHOLD)) unique.push(c);
  }
  kept = unique;

  // 3. Kind diversity, so an answer is not built entirely out of transcripts.
  //    Floored at 3: the ratio is right for a full result set and actively
  //    harmful for a small one. Measured at limit=3 it capped slides at 2 and
  //    filled the last slot with an unrelated syllabus page. Diversity is worth
  //    having when there is room to spare, not when it displaces the answer.
  const kindCap = Math.max(3, Math.ceil(limit * MAX_KIND_RATIO));
  const perKind = new Map<string, number>();
  kept = kept.filter((c) => {
    const n = perKind.get(c.kind) ?? 0;
    if (n >= kindCap) return false;
    perKind.set(c.kind, n + 1);
    return true;
  });

  return kept.slice(0, limit);
}

/**
 * The authority guarantee.
 *
 * gbrain guarantees its synthesized summary chunk survives dedup; ours
 * guarantees the authoritative source does. The specific failure this prevents:
 * a student asks how something is graded, six lecture slides mentioning the
 * topic out-rank the one rubric line that actually answers it, and the model
 * never sees the rubric.
 */
export function guaranteeAuthoritative(
  deduped: Candidate[],
  allCandidates: Candidate[],
  limit: number
): Candidate[] {
  const AUTHORITATIVE: ArtifactKind[] = ["syllabus", "rubric"];
  if (deduped.some((c) => AUTHORITATIVE.includes(c.kind))) return deduped;

  const best = allCandidates.find((c) => AUTHORITATIVE.includes(c.kind));
  if (!best) return deduped;

  // Swap over the weakest result rather than growing the set, so the caller's
  // limit still means what it says.
  const out = deduped.slice(0, Math.max(0, limit - 1));
  out.push(best);
  return out.sort((a, b) => b.score - a.score);
}
