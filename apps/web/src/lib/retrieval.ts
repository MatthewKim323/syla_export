import "server-only";
import {
  applyAuthority,
  applyRecency,
  classifyQuery,
  cosineReScore,
  cosineSimilarity,
  dedup,
  guaranteeAuthoritative,
  rrfFusion,
  shouldSearchMaterial,
  type Candidate,
  type Citation,
  type Coverage,
  type Passage,
  type QueryIntent,
} from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { embedBatch } from "@/lib/embed";
import { EXPANSION_TRIGGER, expandQuery } from "@/lib/expand";
import { rerank } from "@/lib/rerank";
import { recordUsage } from "@/lib/usage";

/**
 * The retrieval pipeline.
 *
 * Stages, in order (docs/RETRIEVAL.md section 1):
 *   1. classify        decide whether the index should be touched at all
 *   2. keyword         always runs, never depends on embeddings
 *   3. vector          HNSW, two-stage CTE
 *   4. fuse            RRF, k=60
 *   5. cosine re-score 0.7 rrf + 0.3 true cosine
 *   6. authority       by artifact kind
 *   7. recency         per-kind hyperbolic decay
 *   8. dedup           four layers + the authority guarantee
 *   9. citations       every passage resolves to something openable
 *
 * Every boost is individually guarded: a failure reorders results rather than
 * failing the request. Keyword search running first and unconditionally is what
 * makes that possible.
 */

/**
 * Minimum true cosine for the best candidate before anything is returned.
 *
 * Measured on the real corpus rather than guessed:
 *
 *   0.109  "what is the capital of France"        genuinely nothing
 *   0.242  "how is my grade calculated"           weak, but a real answer exists
 *   0.440  "explain elasticity"                   good
 *   0.507  "what percent is the midterm worth"    good
 *
 * The first guess of 0.28 sat above a question that Syla could actually answer,
 * and silently returned nothing. 0.20 then cleared everything cleanly for as
 * long as the vector scan was starving on course filters (0037): the nearest
 * chunks it failed to reach were exactly the ones that score an out-of-scope
 * question honestly.
 *
 * Re-measured after 0037, when the healthy scan moved the populations:
 *
 *   0.2096  "explain quantum entanglement"     best in-corpus chunk, unanswerable
 *   0.3094  "what is a giffin good"            weakest genuinely answerable (typo)
 *   0.4220  grading-policy family               next answerable above it
 *
 * 0.26 is the midpoint of the measured gap, with 0.05 of margin to the
 * strongest refusal and 0.05 to the weakest answer. The eval's calibration
 * section re-measures both edges on every run, so the next time the corpus
 * moves them, the number moves on data rather than on a bug report.
 */
export const RELEVANCE_FLOOR = 0.26;

/**
 * Minimum true cosine for an individual passage to be returned.
 *
 * RELEVANCE_FLOOR decides whether to answer at all, judged on the best
 * candidate. It said nothing about the other seven, so a question with one
 * strong match came back with one strong match and a tail of whatever ranked
 * next. In ChatGPT that renders as a source card listing eight documents, six
 * of which have nothing to do with the question, which reads as Syla not
 * knowing what it holds.
 *
 * Measured per passage on the real corpus:
 *
 *   0.436 - 0.505   "ridge regression", every passage genuinely on topic
 *   0.585 - 0.661   "substitution effect", the five that answer it
 *   0.349 - 0.395   the tail of that same query: problem sets that mention it
 *   0.160 - 0.314   "search my classes", which has no topic at all
 *
 * 0.40 sits in the gap between the passages that answer a question and the
 * ones that merely share vocabulary with it.
 *
 * Note this cannot be a ratio to the best passage. A query with no topic
 * scores uniformly mediocre, so its worst passage is 0.92 of its best, while a
 * good query's honest tail is 0.53 of its best. Relative scoring keeps exactly
 * the wrong ones.
 */
export const PASSAGE_FLOOR = 0.4;

export interface RetrievalOptions {
  userId: string;
  query: string;
  courseIds?: string[] | null;
  limit?: number;
  /**
   * Record the candidate ordering after every stage.
   *
   * Off in production. The eval harness turns it on because "nDCG fell" is not
   * a diagnosis: the useful fact is that the passage answering the question was
   * ranked 14th after fusion and then dropped by dedup, which points at one
   * stage instead of the whole pipeline.
   */
  trace?: boolean;
}

/** One candidate as seen at a stage boundary. */
export interface TracedCandidate {
  chunkId: string;
  artifactId: string;
  artifactTitle: string;
  page: number | null;
  kind: string;
  score: number;
}

export interface RetrievalDebug {
  intent: QueryIntent;
  keywordHits: number;
  vectorHits: number;
  fusedHits: number;
  vectorEnabled: boolean;
  rerankApplied: boolean;
  latencyMs: number;
  /** True cosine of the best candidate, before any boost. Drives the floor. */
  topCosine?: number;
  rerankCostUsd?: number;
  /**
   * Why a stage produced nothing. Every stage here is allowed to fail without
   * failing the request, which is correct behaviour and also a perfect way to
   * hide a broken stage forever. Recording the reason is what makes a silent
   * degradation debuggable instead of invisible.
   */
  stageErrors: Record<string, string>;
  /** How many passages ranked well enough to survive dedup but not to be shown. */
  passagesBelowFloor?: number;
  /** Multi-query expansion: fired only in the weak-cosine zone. */
  expansionApplied?: boolean;
  expansionQueries?: number;
  expansionCostUsd?: number;
  /** Present only when RetrievalOptions.trace is set. Ordered per stage. */
  trace?: Record<string, TracedCandidate[]>;
  /**
   * Wall-clock per stage, in milliseconds.
   *
   * Always on: seven Date.now() calls cost nothing against a pipeline that
   * makes network round trips, and "retrieval is slow" without knowing which
   * stage is slow starts a hunt instead of a fix.
   */
  stageMs: Record<string, number>;
}

export interface RetrievalOutcome {
  passages: Passage[];
  coverage: Coverage;
  debug: RetrievalDebug;
  /**
   * The query vector this search already paid for.
   *
   * Handed back so learning memory can cluster recurring questions without
   * embedding anything a second time. Not for display, and deliberately not on
   * `debug`, which gets serialised into trace responses.
   */
  queryEmbedding?: number[] | null;
}

interface Row {
  chunk_id: string;
  artifact_id: string;
  course_id: string;
  text: string;
  page: number | null;
  section: string | null;
  artifact_title: string;
  kind: Candidate["kind"];
  source_url: string | null;
  effective_date: string | null;
  course_code: string | null;
  math_score: number;
  score: number;
}

const toCandidate = (r: Row): Candidate => ({
  chunkId: r.chunk_id,
  artifactId: r.artifact_id,
  courseId: r.course_id,
  text: r.text,
  page: r.page,
  section: r.section,
  artifactTitle: r.artifact_title,
  kind: r.kind,
  sourceUrl: r.source_url,
  effectiveDate: r.effective_date,
  courseCode: r.course_code,
  mathScore: r.math_score,
  score: r.score,
});

/**
 * Strip the breadcrumb header before handing text to a model.
 *
 * The header exists to help the chunk get found; once found, the same
 * information is in the citation, and repeating it just wastes context.
 */
function stripBreadcrumb(text: string): string {
  const split = text.indexOf("\n\n");
  return split > 0 && split < 200 ? text.slice(split + 2) : text;
}

/**
 * Stages the eval harness may switch off, read once per request.
 *
 * Exists for exactly one purpose: proving each stage earns its place. An
 * ablation study that cannot turn a stage off measures nothing, and a pipeline
 * whose stages are never measured individually accumulates stages the way an
 * attic accumulates boxes. Never set in production; unset, every stage runs.
 */
function ablated(): Set<string> {
  return new Set(
    (process.env.SYLA_RETRIEVAL_ABLATE ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

export async function retrieve(options: RetrievalOptions): Promise<RetrievalOutcome> {
  const started = Date.now();
  const { userId, query, courseIds = null, limit = 8, trace = false } = options;
  const intent = classifyQuery(query);
  const admin = createAdminClient();
  const off = ablated();

  const debug: RetrievalDebug = {
    intent,
    keywordHits: 0,
    vectorHits: 0,
    fusedHits: 0,
    vectorEnabled: false,
    rerankApplied: false,
    latencyMs: 0,
    stageErrors: {},
    stageMs: {},
  };
  if (trace) debug.trace = {};

  /** No-op unless tracing. Kept cheap so production pays nothing for it. */
  const mark = (stage: string, list: Candidate[]) => {
    if (!debug.trace) return;
    debug.trace[stage] = list.map((c) => ({
      chunkId: c.chunkId,
      artifactId: c.artifactId,
      artifactTitle: c.artifactTitle,
      page: c.page,
      kind: c.kind,
      score: Number(c.score.toFixed(5)),
    }));
  };

  /**
   * Chunk embeddings fetched once per request, whoever asks.
   *
   * Three stages read embeddings — the re-score, the relevance floor, and the
   * per-passage floor — and each was paying its own round trip for rows the
   * previous stage had already pulled. The floor reads a subset of what the
   * re-score fetched; the per-passage floor mostly re-reads the same again.
   * Measured before: three fetches, ~850ms of p50 between them. The memo
   * fetches only ids it has not seen, so the second and third reads are free.
   */
  const embeddingMemo = new Map<string, number[]>();
  const embeddingsFor = async (chunkIds: string[]): Promise<Map<string, number[]>> => {
    const missing = chunkIds.filter((id) => !embeddingMemo.has(id));
    if (missing.length) {
      const fetched = await fetchEmbeddings(admin, userId, missing);
      for (const [id, vec] of fetched) embeddingMemo.set(id, vec);
    }
    const out = new Map<string, number[]>();
    for (const id of chunkIds) {
      const vec = embeddingMemo.get(id);
      if (vec) out.set(id, vec);
    }
    return out;
  };

  const coverage = await getCoverage(userId, courseIds);

  // A purely structured question never touches the index. The MCP tool boundary
  // enforces this properly; this is a second line of defence for callers that
  // reach retrieval directly.
  if (!shouldSearchMaterial(intent.intent)) {
    debug.latencyMs = Date.now() - started;
    return { passages: [], coverage, debug };
  }

  const innerLimit = Math.max(limit * 5, 40);

  // --- keyword and vector, concurrently ------------------------------------
  // Independent by construction: keyword never touches embeddings, vector never
  // reads tsvectors. Running them in sequence billed the student both round
  // trips end to end; concurrent, the slower one sets the pace. Each branch
  // keeps its own failure isolation, so one going down still degrades to the
  // other exactly as before.
  let keyword: Candidate[] = [];
  let vector: Candidate[] = [];
  let queryEmbedding: number[] | null = null;

  const keywordSearch = async () => {
    const t0 = Date.now();
    if (off.has("keyword")) {
      debug.stageErrors.keyword = "ablated";
    } else try {
      const { data, error } = await admin.rpc("syla_search_keyword", {
        p_user: userId,
        p_courses: courseIds,
        p_query: query,
        p_limit: innerLimit,
      });
      if (error) debug.stageErrors.keyword = error.message;
      keyword = ((data ?? []) as Row[]).map(toCandidate);
      debug.keywordHits = keyword.length;
    } catch (e) {
      // Degrade to vector-only rather than failing the request.
      debug.stageErrors.keyword = (e as Error).message;
    }
    debug.stageMs.keyword = Date.now() - t0;
  };

  const vectorSearch = async () => {
    const t0 = Date.now();
    if (off.has("vector")) {
      // The whole semantic half: no embedding, so the floor and re-score
      // downstream degrade exactly as they do when the provider is down.
      debug.stageErrors.vector = "ablated";
    } else try {
      const embedded = await embedBatch([query]);
      queryEmbedding = embedded.embeddings[0] ?? null;
      if (queryEmbedding) {
        const { data, error } = await admin.rpc("syla_search_vector", {
          p_user: userId,
          p_courses: courseIds,
          p_embedding: `[${queryEmbedding.join(",")}]`,
          p_limit: innerLimit,
        });
        if (error) debug.stageErrors.vector = error.message;
        vector = ((data ?? []) as Row[]).map(toCandidate);
        debug.vectorHits = vector.length;
        debug.vectorEnabled = true;
      }
    } catch (e) {
      // No embedding provider, or it is down. Keyword results still answer.
      debug.stageErrors.embed = (e as Error).message;
    }
    debug.stageMs.vector = Date.now() - t0;
  };

  await Promise.all([keywordSearch(), vectorSearch()]);
  // Marked after both settle, so the trace keeps its stable stage order.
  mark("keyword", keyword);
  mark("vector", vector);

  // Closure-assigned above, so narrowing needs a local the compiler can trust.
  const qe: number[] | null = queryEmbedding;

  if (!keyword.length && !vector.length) {
    debug.latencyMs = Date.now() - started;
    return { passages: [], coverage, debug, queryEmbedding };
  }

  // --- fuse ---------------------------------------------------------------
  let fused = rrfFusion([vector, keyword].filter((l) => l.length));
  debug.fusedHits = fused.length;
  mark("fused", fused);

  // --- cosine re-score ----------------------------------------------------
  // Gives keyword-only winners a semantic check they never had.
  const tRescore = Date.now();
  if (!off.has("rescore") && qe && fused.length) {
    try {
      const embeddings = await embeddingsFor(fused.slice(0, innerLimit).map((c) => c.chunkId));
      fused = cosineReScore(fused, qe, embeddings);
      mark("rescored", fused);
    } catch {
      // Keep fusion order.
    }
  }
  debug.stageMs.rescore = Date.now() - tRescore;

  // --- boosts -------------------------------------------------------------
  if (!off.has("authority")) {
    try {
      fused = applyAuthority(fused, intent.examPrep);
    } catch {
      /* ranking degrades, request does not */
    }
  }
  if (!off.has("recency")) {
    try {
      fused = applyRecency(fused, intent.recency);
    } catch {
      /* ranking degrades, request does not */
    }
  }
  fused.sort((a, b) => b.score - a.score);
  mark("boosted", fused);

  // --- relevance floor ------------------------------------------------------
  // Without one, every query returns something. "What is the capital of France"
  // came back with five economics passages scoring up to 0.99, because RRF
  // normalises against the best result in the set rather than against any
  // absolute notion of relevance, and the boosts then multiply that up.
  //
  // Measured against raw cosine, not the boosted score: authority and recency
  // are meant to reorder plausible candidates, not to make an irrelevant one
  // look confident.
  const tFloor = Date.now();
  if (!off.has("floor") && qe) {
    try {
      const embeddings = await embeddingsFor(fused.slice(0, 5).map((c) => c.chunkId));
      const best = Math.max(
        ...fused.slice(0, 5).map((c) => {
          const e = embeddings.get(c.chunkId);
          return e ? cosineSimilarity(qe, e) : 0;
        }),
        0
      );
      debug.topCosine = Number(best.toFixed(4));
      if (best < RELEVANCE_FLOOR) {
        debug.latencyMs = Date.now() - started;
        debug.stageErrors.floor = `top cosine ${best.toFixed(3)} below ${RELEVANCE_FLOOR}`;
        return { passages: [], coverage, debug, queryEmbedding };
      }
    } catch {
      // Cannot measure, so do not gate. Returning something imperfect beats
      // returning nothing because a lookup failed.
    }
  }
  debug.stageMs.floor = Date.now() - tFloor;

  // --- multi-query expansion ------------------------------------------------
  // Only the weak zone pays for this. A first pass that already retrieves
  // strongly (best cosine above the trigger) gains nothing from a second
  // phrasing, and most questions are that; the soft tail — typos, casual
  // phrasing, vocabulary that never appears on a slide — is where a rewrite
  // in the professor's words finds what the student's words missed.
  const tExpand = Date.now();
  if (
    !off.has("expand") &&
    qe &&
    debug.topCosine != null &&
    debug.topCosine >= RELEVANCE_FLOOR &&
    debug.topCosine < EXPANSION_TRIGGER
  ) {
    try {
      const expansion = await expandQuery(query);
      debug.expansionQueries = expansion.queries.length;
      debug.expansionCostUsd = Number(expansion.costUsd.toFixed(6));
      if (expansion.costUsd > 0) {
        void recordUsage(admin, {
          userId,
          operation: "expand",
          model: "gpt-4.1-nano",
          costUsd: expansion.costUsd,
        });
      }

      if (expansion.queries.length) {
        const embedded = await embedBatch(expansion.queries);
        const searches = embedded.embeddings.map(async (vec) => {
          if (!vec) return [] as Candidate[];
          const { data, error } = await admin.rpc("syla_search_vector", {
            p_user: userId,
            p_courses: courseIds,
            p_embedding: `[${vec.join(",")}]`,
            p_limit: innerLimit,
          });
          if (error) throw new Error(error.message);
          return ((data ?? []) as Row[]).map(toCandidate);
        });
        const expansionLists = (await Promise.all(searches)).filter((l) => l.length);

        if (expansionLists.length) {
          // Re-fuse from the original lists plus the rewrites' lists, then
          // re-score against the ORIGINAL question's embedding: relevance is
          // to what the student asked, not to our paraphrase of it.
          fused = rrfFusion(
            [vector, keyword, ...expansionLists].filter((l) => l.length)
          );
          try {
            const embeddings = await embeddingsFor(
              fused.slice(0, innerLimit).map((c) => c.chunkId)
            );
            fused = cosineReScore(fused, qe, embeddings);
          } catch {
            // Fusion order stands.
          }
          if (!off.has("authority")) {
            try {
              fused = applyAuthority(fused, intent.examPrep);
            } catch { /* ranking degrades, request does not */ }
          }
          if (!off.has("recency")) {
            try {
              fused = applyRecency(fused, intent.recency);
            } catch { /* ranking degrades, request does not */ }
          }
          fused.sort((a, b) => b.score - a.score);
          debug.expansionApplied = true;
          debug.fusedHits = fused.length;
          mark("expanded", fused);
        }
      }
    } catch (e) {
      // An upgrade, never a dependency: the first-pass ranking stands.
      debug.stageErrors.expand = (e as Error).message;
    }
  }
  debug.stageMs.expand = Date.now() - tExpand;

  // --- rerank ---------------------------------------------------------------
  // Runs after the boosts and before dedup, so the judge sees candidates in
  // their boosted order and dedup then operates on the final ranking. Optional
  // by construction: any failure leaves the order untouched.
  const tRerank = Date.now();
  if (!off.has("rerank")) try {
    const outcome = await rerank(query, fused, limit);
    fused = outcome.candidates;
    mark("reranked", fused);
    debug.rerankApplied = outcome.applied;
    debug.rerankCostUsd = Number(outcome.costUsd.toFixed(6));
    // Not awaited: retrieval is on the path a student is waiting on, and
    // recording what it cost must not add latency to the answer.
    void recordUsage(admin, {
      userId,
      operation: "rerank",
      model: "gpt-4.1-nano",
      costUsd: outcome.costUsd,
    });
    if (!outcome.applied && outcome.reason) debug.stageErrors.rerank = outcome.reason;
  } catch (e) {
    debug.stageErrors.rerank = (e as Error).message;
  }
  debug.stageMs.rerank = Date.now() - tRerank;

  // --- dedup --------------------------------------------------------------
  // The authority guarantee only fires when authority is actually at stake.
  // Applied to every question it becomes noise: measured on the real corpus,
  // "explain what an interaction term is" surfaced the syllabus at rank 3,
  // which answers nothing. Grading, policy, and requirement questions are the
  // ones where a missing rubric line is a wrong answer.
  const base = dedup(fused, limit);
  const deduped =
    intent.authority === "strong" ? guaranteeAuthoritative(base, fused, limit) : base;

  mark("deduped", deduped);

  // --- per-passage relevance ------------------------------------------------
  // Trim the tail. Everything above decided the ordering; this decides whether
  // a passage earns a place in the answer at all.
  const tPassageFloor = Date.now();
  let finalCandidates = deduped;
  if (!off.has("passage-floor") && qe && deduped.length > 1) {
    try {
      const embeddings = await embeddingsFor(deduped.map((c) => c.chunkId));
      const scored = deduped.map((c) => {
        const e = embeddings.get(c.chunkId);
        return { candidate: c, cosine: e ? cosineSimilarity(qe, e) : 0 };
      });
      const kept = scored.filter((s) => s.cosine >= PASSAGE_FLOOR);

      // Never drop everything here. RELEVANCE_FLOOR has already ruled that this
      // question is worth answering, and returning nothing after that decision
      // would silently contradict it. The single best passage survives so a
      // weak but real answer degrades to one citation rather than to none.
      finalCandidates = kept.length
        ? kept.map((s) => s.candidate)
        : [scored.reduce((a, b) => (b.cosine > a.cosine ? b : a)).candidate];

      debug.passagesBelowFloor = deduped.length - finalCandidates.length;
    } catch {
      // Cannot measure, so do not trim. An imperfect answer beats none.
    }
  }
  debug.stageMs.passageFloor = Date.now() - tPassageFloor;

  debug.latencyMs = Date.now() - started;
  return { passages: finalCandidates.map(toPassage), coverage, debug, queryEmbedding };
}

function toPassage(c: Candidate): Passage {
  const citation: Citation = {
    artifactId: c.artifactId,
    artifact: c.artifactTitle,
    course: c.courseCode ?? "",
    kind: c.kind,
    page: c.page,
    section: c.section,
    date: c.effectiveDate,
    url: c.sourceUrl,
  };
  return { text: stripBreadcrumb(c.text), citation, score: Number(c.score.toFixed(4)) };
}

async function fetchEmbeddings(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  chunkIds: string[]
): Promise<Map<string, number[]>> {
  const map = new Map<string, number[]>();
  if (!chunkIds.length) return map;

  const { data } = await admin
    .from("chunks")
    .select("id, embedding")
    .eq("user_id", userId)
    .in("id", chunkIds);

  for (const row of data ?? []) {
    const raw = row.embedding as unknown;
    // pgvector comes back over PostgREST as its bracketed text form.
    const parsed =
      typeof raw === "string"
        ? raw.slice(1, -1).split(",").map(Number)
        : Array.isArray(raw)
          ? (raw as number[])
          : null;
    if (parsed) map.set(row.id as string, parsed);
  }
  return map;
}

/**
 * What Syla actually holds for this scope.
 *
 * Not decoration. Without it a model cannot distinguish "Syla has nothing on
 * this" from "the answer is no", and it will fill the gap from its own weights.
 */
async function getCoverage(userId: string, courseIds: string[] | null): Promise<Coverage> {
  const admin = createAdminClient();

  let artifacts = admin
    .from("artifacts")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("parse_status", "parsed");
  if (courseIds?.length) artifacts = artifacts.in("course_id", courseIds);

  let courses = admin.from("courses").select("code, last_synced_at").eq("user_id", userId);
  if (courseIds?.length) courses = courses.in("id", courseIds);

  const [{ count }, { data: courseRows }] = await Promise.all([artifacts, courses]);

  const lastSynced =
    (courseRows ?? [])
      .map((c) => c.last_synced_at as string | null)
      .filter(Boolean)
      .sort()
      .at(-1) ?? null;

  const scope = courseIds?.length
    ? ((courseRows ?? []).map((c) => c.code).filter(Boolean).join(", ") || "selected courses")
    : "all courses";

  return { materialsIndexed: count ?? 0, lastSyncedAt: lastSynced, scope };
}
