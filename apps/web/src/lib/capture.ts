import "server-only";
import type { Passage } from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import type { RetrievalDebug } from "@/lib/retrieval";

/**
 * Keep the questions students actually ask.
 *
 * The eval set is 35 questions written by someone who knows how the retrieval
 * works, which is exactly what makes them the wrong questions. They are phrased
 * the way the pipeline likes and they probe the failure modes I had already
 * thought of. Nobody in the wild types "what is a Giffen good"; they type "wait
 * what was the giffen thing he said". Only real usage produces that, and
 * without it the eval measures how well Syla answers me.
 *
 * Capturing the ranking alongside the query is what makes replay possible. A
 * saved query on its own is a string, and comparing a new pipeline against it
 * is guesswork; saved against the ranking it originally produced, it is a
 * measurement.
 *
 * Never blocks the answer, and never stores passage text. The text is already
 * in `chunks`, and a second copy is a second thing to find when someone asks to
 * be forgotten.
 */

/** Past this a query is a paste, not a question, and it will never be an eval case. */
const MAX_QUERY_CHARS = 300;

/** Traces older than this are deleted. They describe a pipeline that no longer exists. */
export const TRACE_RETENTION_DAYS = 60;

export async function recordRetrieval(input: {
  userId: string;
  query: string;
  courseIds: string[] | null;
  passages: Passage[];
  debug: RetrievalDebug;
}): Promise<void> {
  const query = input.query.trim();
  if (!query || query.length > MAX_QUERY_CHARS) return;

  try {
    const admin = createAdminClient();
    await admin.from("retrieval_traces").insert({
      user_id: input.userId,
      query,
      course_ids: input.courseIds,
      intent: input.debug.intent?.intent ?? null,
      // Artifact and page rather than chunk id, deliberately: that is the grain
      // the eval judges relevance at, so a captured trace can be compared to a
      // qrel without a translation step. Re-chunking the corpus changes every
      // chunk id and would silently invalidate every stored trace.
      results: input.passages.map((p, rank) => ({
        rank,
        artifactId: p.citation.artifactId,
        artifact: p.citation.artifact,
        course: p.citation.course,
        kind: p.citation.kind,
        page: p.citation.page,
        score: Number(p.score.toFixed(5)),
      })),
      stats: {
        keywordHits: input.debug.keywordHits,
        vectorHits: input.debug.vectorHits,
        fusedHits: input.debug.fusedHits,
        vectorEnabled: input.debug.vectorEnabled,
        rerankApplied: input.debug.rerankApplied,
        passagesBelowFloor: input.debug.passagesBelowFloor ?? 0,
        // Kept because a stage that quietly stopped running looks exactly like
        // a ranking regression when you come back to this row in a month.
        stageErrors: input.debug.stageErrors,
      },
      top_cosine: input.debug.topCosine ?? null,
      latency_ms: input.debug.latencyMs,
    });
  } catch {
    // A capture that fails is a lost eval case, not a failed answer.
  }
}

/** Fire-and-forget. Nothing waits on this. */
export function recordRetrievalAsync(input: Parameters<typeof recordRetrieval>[0]): void {
  void recordRetrieval(input).catch(() => {});
}

export interface CapturedTrace {
  id: string;
  query: string;
  intent: string | null;
  topCosine: number | null;
  latencyMs: number | null;
  occurredAt: string;
  results: {
    rank: number;
    artifactId: string;
    artifact: string;
    course: string | null;
    kind: string;
    page: number | null;
    score: number;
  }[];
  stats: Record<string, unknown>;
}

/**
 * Traces nobody has judged yet.
 *
 * Ordered by weakness rather than by recency, because the queries worth turning
 * into eval cases are the ones the pipeline did badly on. A capture that
 * returned a confident, correct answer teaches the eval set nothing it does not
 * already know.
 */
export async function unjudgedTraces(limit = 40): Promise<CapturedTrace[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("retrieval_traces")
    .select("id, query, intent, top_cosine, latency_ms, occurred_at, results, stats")
    .is("verdict", null)
    .order("top_cosine", { ascending: true, nullsFirst: true })
    .limit(limit);

  return (data ?? []).map((r) => ({
    id: r.id as string,
    query: r.query as string,
    intent: (r.intent as string | null) ?? null,
    topCosine: (r.top_cosine as number | null) ?? null,
    latencyMs: (r.latency_ms as number | null) ?? null,
    occurredAt: r.occurred_at as string,
    results: (r.results ?? []) as CapturedTrace["results"],
    stats: (r.stats ?? {}) as Record<string, unknown>,
  }));
}

/** Mark a trace as reviewed, so it stops appearing in the queue. */
export async function judgeTrace(id: string, verdict: string): Promise<void> {
  const admin = createAdminClient();
  await admin.from("retrieval_traces").update({ verdict }).eq("id", id);
}

/** Erase a student's captured questions. Paired with the study-history control. */
export async function forgetTraces(userId: string): Promise<void> {
  const admin = createAdminClient();
  await admin.from("retrieval_traces").delete().eq("user_id", userId);
}
