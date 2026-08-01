import "server-only";
import {
  applyAuthority,
  applyRecency,
  classifyQuery,
  cosineReScore,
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

export interface RetrievalOptions {
  userId: string;
  query: string;
  courseIds?: string[] | null;
  limit?: number;
}

export interface RetrievalDebug {
  intent: QueryIntent;
  keywordHits: number;
  vectorHits: number;
  fusedHits: number;
  vectorEnabled: boolean;
  rerankApplied: boolean;
  latencyMs: number;
  /**
   * Why a stage produced nothing. Every stage here is allowed to fail without
   * failing the request, which is correct behaviour and also a perfect way to
   * hide a broken stage forever. Recording the reason is what makes a silent
   * degradation debuggable instead of invisible.
   */
  stageErrors: Record<string, string>;
}

export interface RetrievalOutcome {
  passages: Passage[];
  coverage: Coverage;
  debug: RetrievalDebug;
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

export async function retrieve(options: RetrievalOptions): Promise<RetrievalOutcome> {
  const started = Date.now();
  const { userId, query, courseIds = null, limit = 8 } = options;
  const intent = classifyQuery(query);
  const admin = createAdminClient();

  const debug: RetrievalDebug = {
    intent,
    keywordHits: 0,
    vectorHits: 0,
    fusedHits: 0,
    vectorEnabled: false,
    rerankApplied: false,
    latencyMs: 0,
    stageErrors: {},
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

  // --- keyword: always, and never blocking on embeddings ------------------
  let keyword: Candidate[] = [];
  try {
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

  // --- vector -------------------------------------------------------------
  let vector: Candidate[] = [];
  let queryEmbedding: number[] | null = null;
  try {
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

  if (!keyword.length && !vector.length) {
    debug.latencyMs = Date.now() - started;
    return { passages: [], coverage, debug };
  }

  // --- fuse ---------------------------------------------------------------
  let fused = rrfFusion([vector, keyword].filter((l) => l.length));
  debug.fusedHits = fused.length;

  // --- cosine re-score ----------------------------------------------------
  // Gives keyword-only winners a semantic check they never had.
  if (queryEmbedding && fused.length) {
    try {
      const embeddings = await fetchEmbeddings(
        admin,
        userId,
        fused.slice(0, innerLimit).map((c) => c.chunkId)
      );
      fused = cosineReScore(fused, queryEmbedding, embeddings);
    } catch {
      // Keep fusion order.
    }
  }

  // --- boosts -------------------------------------------------------------
  try {
    fused = applyAuthority(fused);
  } catch {
    /* ranking degrades, request does not */
  }
  try {
    fused = applyRecency(fused, intent.recency);
  } catch {
    /* ranking degrades, request does not */
  }
  fused.sort((a, b) => b.score - a.score);

  // --- dedup --------------------------------------------------------------
  // The authority guarantee only fires when authority is actually at stake.
  // Applied to every question it becomes noise: measured on the real corpus,
  // "explain what an interaction term is" surfaced the syllabus at rank 3,
  // which answers nothing. Grading, policy, and requirement questions are the
  // ones where a missing rubric line is a wrong answer.
  const base = dedup(fused, limit);
  const deduped =
    intent.authority === "strong" ? guaranteeAuthoritative(base, fused, limit) : base;

  debug.latencyMs = Date.now() - started;
  return { passages: deduped.map(toPassage), coverage, debug };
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
