import { NextResponse, type NextRequest } from "next/server";
import { buildChunks, detectMath, estimateTokens, isBoilerplateChunk, type Tier } from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { authenticateDevice, DEVICE_CORS } from "@/lib/device-auth";
import { consume } from "@/lib/rate-limit";
import { embedBatch, toVectorLiteral } from "@/lib/embed";
import { checkSpend, invalidateSpend, recordUsage } from "@/lib/usage";
import { fail } from "@/lib/errors";

/**
 * Index whatever is still pending for this user, a bounded slice at a time.
 *
 * Two jobs, in order:
 *   1. Chunk text-native artifacts (announcements, Canvas pages). These arrive
 *      as HTML during sync and need no download or parse, so they are chunked
 *      here rather than making ingest slower.
 *   2. Embed any chunk that has no vector yet.
 *
 * Deliberately resumable and bounded rather than "index everything now": a
 * first sync can be thousands of chunks, and a single request that tries to do
 * all of it will hit a timeout and lose the work it already paid for. The caller
 * loops until `remaining` reaches zero.
 */

export const maxDuration = 60;

const CHUNK_ARTIFACT_LIMIT = 40;
const EMBED_LIMIT = 128;

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: DEVICE_CORS });
}

export async function POST(request: NextRequest) {
  const identity = await authenticateDevice(request);
  if (!identity) {
    return NextResponse.json({ error: "invalid_device" }, { status: 401, headers: DEVICE_CORS });
  }
  const { userId } = identity;

  const gate = await consume("embed", identity.deviceId);
  if (!gate.allowed) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSeconds: gate.retryAfterSeconds },
      { status: 429, headers: { ...DEVICE_CORS, "Retry-After": String(gate.retryAfterSeconds) } }
    );
  }
  const admin = createAdminClient();

  // Indexing is where the money actually goes, so this is where refusing
  // matters. A hard stop rather than a degrade: there is no cheaper way to
  // produce an embedding, and half-indexing a corpus is worse than pausing it.
  const { data: spender } = await admin.from("users").select("tier").eq("id", userId).single();
  const spend = await checkSpend(admin, userId, (spender?.tier ?? "free") as Tier, "indexing");
  if (!spend.allowed) {
    return NextResponse.json(
      {
        error: "spend_limit_reached",
        reason: spend.reason,
        spentUsd: spend.spentUsd,
        capUsd: spend.capUsd,
      },
      { status: 402, headers: DEVICE_CORS }
    );
  }

  let chunksCreated = 0;

  // --- 1. chunk text-native artifacts -------------------------------------
  const { data: pendingText } = await admin
    .from("artifacts")
    .select("id, course_id, title, raw_content, courses(code)")
    .eq("user_id", userId)
    .eq("parse_status", "parsed")
    .not("raw_content", "is", null)
    .limit(CHUNK_ARTIFACT_LIMIT);

  for (const artifact of pendingText ?? []) {
    const { count } = await admin
      .from("chunks")
      .select("id", { count: "exact", head: true })
      .eq("artifact_id", artifact.id);
    if (count && count > 0) continue;

    const embedded = artifact.courses as unknown;
    const courseCode =
      (Array.isArray(embedded)
        ? (embedded[0] as { code?: string | null } | undefined)?.code
        : (embedded as { code?: string | null } | null)?.code) ?? null;

    const built = buildChunks(
      // No pagination on an announcement, so page stays null and the citation
      // falls back to title and date.
      [{ page: null, text: artifact.raw_content as string, heading: artifact.title }],
      { courseCode, artifactTitle: artifact.title }
    );
    const usable = built.filter((c) => !isBoilerplateChunk(c.text));
    if (!usable.length) continue;

    const { error } = await admin.from("chunks").insert(
      usable.map((c) => ({
        user_id: userId,
        course_id: artifact.course_id,
        artifact_id: artifact.id,
        ordinal: c.ordinal,
        text: c.text,
        artifact_title: artifact.title,
        heading: c.section,
        page: c.page,
        section: c.section,
        token_count: estimateTokens(c.text),
        math_score: detectMath(c.text).score,
        chunk_source: "body" as const,
      }))
    );
    if (!error) chunksCreated += usable.length;
  }

  // --- 2. embed ------------------------------------------------------------
  const { data: pending } = await admin
    .from("chunks")
    .select("id, text")
    .eq("user_id", userId)
    .is("embedding", null)
    .limit(EMBED_LIMIT);

  let embedded = 0;
  let tokens = 0;
  let costUsd = 0;

  if (pending?.length) {
    let result;
    try {
      result = await embedBatch(pending.map((c) => c.text));
    } catch (e) {
      // 502, because the provider failed rather than the request being wrong.
      // The message is a whole OpenAI response body and belongs in the log.
      return fail("embed_failed", 502, e, { headers: DEVICE_CORS, userId });
    }

    tokens = result.promptTokens;
    costUsd = result.costUsd;
    await recordUsage(admin, {
      userId,
      operation: "embed",
      model: "text-embedding-3-large",
      inputTokens: result.promptTokens ?? 0,
      costUsd,
    });

    // Written one row at a time. Batching these through PostgREST means an
    // upsert, and an upsert on a partial row set nulls every column it omits.
    await Promise.all(
      result.embeddings.map((embedding, i) => {
        const chunk = pending[i];
        if (!chunk) return Promise.resolve();
        return admin
          .from("chunks")
          .update({ embedding: toVectorLiteral(embedding) })
          .eq("id", chunk.id)
          .eq("user_id", userId);
      })
    );
    embedded = result.embeddings.length;
    // A batch of 128 embeddings is the fastest this route can move money, so
    // the cached sum is dropped rather than left to expire.
    invalidateSpend(userId);
  }

  const { count: remaining } = await admin
    .from("chunks")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .is("embedding", null);

  return NextResponse.json(
    {
      chunksCreated,
      embedded,
      tokens,
      costUsd: Number(costUsd.toFixed(6)),
      remaining: remaining ?? 0,
    },
    { headers: DEVICE_CORS }
  );
}
