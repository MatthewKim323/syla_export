import "server-only";
import { limitsFor, summarizeStudy, type StudyProfile, type StudySignal, type Tier } from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Recording and reading study attention.
 *
 * Two rules govern this file.
 *
 * Recording never fails the question. A student whose search breaks because a
 * memory insert timed out has been failed twice, and the feature is a nicety
 * while the answer is the product. Every write here is best-effort and silent.
 *
 * Recording is gated on entitlement, not just reading. It would be easy to log
 * everyone and only surface it to paying tiers, and that is quietly the worst
 * option: it collects a record of what people struggled with in order to use it
 * for nothing. If a student is not entitled to learning memory, Syla does not
 * keep one.
 */

/** Longest query worth storing. Past this it is a paste, not a question. */
const MAX_QUERY_CHARS = 300;

/** Signals older than this are deleted outright, not just ignored. */
export const RETENTION_DAYS = 90;

interface SignalInput {
  userId: string;
  /**
   * Omit on the request path.
   *
   * Resolving the tier costs a query, and the entitlement check is the one
   * thing that cannot be skipped, so this deliberately does the lookup itself
   * rather than making every caller thread a plan through to a feature they are
   * not otherwise involved in. It is affordable precisely because nothing waits
   * on this function.
   */
  tier?: Tier;
  courseId?: string | null;
  query: string;
  embedding?: number[] | null;
  tool: string;
  resultCount: number;
  topScore?: number | null;
}

export async function recordStudySignal(input: SignalInput): Promise<void> {
  const query = input.query.trim();
  if (!query || query.length > MAX_QUERY_CHARS) return;

  try {
    const admin = createAdminClient();

    let tier = input.tier;
    if (!tier) {
      const { data } = await admin
        .from("users")
        .select("tier")
        .eq("id", input.userId)
        .maybeSingle();
      tier = (data?.tier as Tier | undefined) ?? "free";
    }
    if (!limitsFor(tier).learningMemory) return;

    await admin.from("study_signals").insert({
      user_id: input.userId,
      course_id: input.courseId ?? null,
      query,
      embedding: input.embedding ? `[${input.embedding.join(",")}]` : null,
      tool: input.tool,
      result_count: input.resultCount,
      top_score: input.topScore ?? null,
    });
  } catch {
    // Swallowed on purpose. See above.
  }
}

/**
 * Fire-and-forget wrapper for request paths.
 *
 * Awaiting the insert would add a round trip to every search for a feature the
 * student is not waiting on. Serverless can kill the function before a detached
 * promise resolves, so a dropped signal is expected and fine: this is a picture
 * of a habit, and a habit survives losing one data point.
 */
export function recordStudySignalAsync(input: SignalInput): void {
  void recordStudySignal(input).catch(() => {});
}

interface SignalRow {
  course_id: string | null;
  query: string;
  embedding: unknown;
  result_count: number;
  top_score: number | null;
  occurred_at: string;
}

/** pgvector comes back as a JSON-ish string over PostgREST. */
function parseEmbedding(raw: unknown): number[] | null {
  if (Array.isArray(raw)) return raw as number[];
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Build a student's profile.
 *
 * Returns an empty profile rather than throwing when the tier is not entitled,
 * so callers do not each have to re-check the plan.
 */
export async function loadStudyProfile(
  userId: string,
  tier: Tier,
  now: number = Date.now()
): Promise<StudyProfile> {
  const blank = summarizeStudy([], now);
  if (!limitsFor(tier).learningMemory) return blank;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("study_signals")
    .select("course_id, query, embedding, result_count, top_score, occurred_at")
    .eq("user_id", userId)
    .order("occurred_at", { ascending: false })
    .limit(600);

  if (error || !data?.length) return blank;

  const courseIds = [...new Set(data.map((r) => r.course_id).filter(Boolean))] as string[];
  const codes = new Map<string, string>();
  if (courseIds.length) {
    const { data: courses } = await admin
      .from("courses")
      .select("id, code")
      .in("id", courseIds);
    for (const c of courses ?? []) codes.set(c.id as string, c.code as string);
  }

  const signals: StudySignal[] = (data as SignalRow[]).map((r) => ({
    courseId: r.course_id,
    courseCode: r.course_id ? codes.get(r.course_id) ?? null : null,
    query: r.query,
    embedding: parseEmbedding(r.embedding),
    resultCount: r.result_count,
    topScore: r.top_score,
    occurredAt: r.occurred_at,
  }));

  return summarizeStudy(signals, now);
}

/** Erase a student's study history. Theirs to erase, so it is a real delete. */
export async function forgetStudyHistory(userId: string): Promise<void> {
  const admin = createAdminClient();
  await admin.from("study_signals").delete().eq("user_id", userId);
}

/** Drop signals past retention. Cheap enough to run opportunistically. */
export async function pruneStudySignals(userId: string): Promise<void> {
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 86_400_000).toISOString();
  try {
    const admin = createAdminClient();
    await admin
      .from("study_signals")
      .delete()
      .eq("user_id", userId)
      .lt("occurred_at", cutoff);
  } catch {
    // Retention is hygiene, not correctness.
  }
}
