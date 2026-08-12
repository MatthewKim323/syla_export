import { NextResponse, type NextRequest } from "next/server";
import { limitsFor, type Tier } from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkSpend, invalidateSpend, recordUsage } from "@/lib/usage";
import { authenticateDevice, DEVICE_CORS, enforceDeviceLimit } from "@/lib/device-auth";
import { CONTEXT_BATCH_SIZE, CONTEXTUAL_KINDS, contextualizeBatch } from "@/lib/contextualize";

/**
 * Write retrieval context for chunks that have none.
 *
 * Bounded and resumable, like the embedding pass: a first run over a real
 * corpus is thousands of chunks, and one request that tries to do all of it
 * times out and loses work it already paid for. The caller loops until
 * `remaining` reaches zero.
 *
 * Clearing `embedding` is what queues a chunk for re-embedding, so the two
 * passes compose without a separate job table.
 */

export const maxDuration = 60;

/** One artifact per request. Its document is the cached prefix for every batch. */
const ARTIFACTS_PER_RUN = 2;

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: DEVICE_CORS });
}

export async function POST(request: NextRequest) {
  const identity = await authenticateDevice(request);
  if (!identity) {
    return NextResponse.json({ error: "invalid_device" }, { status: 401, headers: DEVICE_CORS });
  }
  const { userId } = identity;

  // Metered before the tier is even read, because that read is a database round
  // trip and a limiter should be the cheapest thing in the request.
  const limited = await enforceDeviceLimit(identity, "contextualize");
  if (limited) return limited;

  const admin = createAdminClient();

  const { data: user } = await admin.from("users").select("tier").eq("id", userId).single();
  const tier = (user?.tier ?? "free") as Tier;
  if (!limitsFor(tier).contextualRetrieval) {
    return NextResponse.json(
      { error: "requires_pro", tier },
      { status: 402, headers: DEVICE_CORS }
    );
  }

  // Artifacts still holding uncontextualised chunks.
  const { data: pending } = await admin
    .from("chunks")
    .select("artifact_id, artifacts!inner(kind)")
    .eq("user_id", userId)
    .is("context", null)
    .in("artifacts.kind", CONTEXTUAL_KINDS)
    .limit(400);

  const artifactIds = [...new Set((pending ?? []).map((r) => r.artifact_id as string))].slice(
    0,
    ARTIFACTS_PER_RUN
  );

  const spend = await checkSpend(admin, userId, tier, "indexing");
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

  let contextualized = 0;
  let costUsd = 0;
  const errors: string[] = [];

  for (const artifactId of artifactIds) {
    const { data: artifact } = await admin
      .from("artifacts")
      .select("title, courses(code)")
      .eq("id", artifactId)
      .eq("user_id", userId)
      .maybeSingle();
    if (!artifact) continue;

    const embedded = artifact.courses as unknown;
    const courseCode =
      (Array.isArray(embedded)
        ? (embedded[0] as { code?: string } | undefined)?.code
        : (embedded as { code?: string } | null)?.code) ?? null;

    const { data: all } = await admin
      .from("chunks")
      .select("id, text, page, context")
      .eq("user_id", userId)
      .eq("artifact_id", artifactId)
      .order("ordinal");

    if (!all?.length) continue;

    // The whole document, so the model can situate any part of it.
    const documentText = all
      .map((c) => {
        const split = c.text.indexOf("\n\n");
        return split > 0 && split < 200 ? c.text.slice(split + 2) : c.text;
      })
      .join("\n");

    const todo = all.filter((c) => c.context === null);

    for (let i = 0; i < todo.length; i += CONTEXT_BATCH_SIZE) {
      const batch = todo.slice(i, i + CONTEXT_BATCH_SIZE);
      const result = await contextualizeBatch(
        artifact.title,
        courseCode,
        documentText,
        batch.map((c) => ({ id: c.id, text: c.text, page: c.page }))
      );
      costUsd += result.costUsd;
      await recordUsage(admin, {
        userId,
        operation: "contextualize",
        model: "gpt-4.1-nano",
        costUsd: result.costUsd,
      });
      if (result.error) {
        errors.push(result.error);
        continue;
      }

      await Promise.all(
        batch.map((chunk) => {
          const context = result.contexts.get(chunk.id);
          if (!context) return Promise.resolve();
          contextualized += 1;
          // Context is prepended to the embedded text and stored separately, so
          // the original extraction survives and the prompt can be improved
          // later without re-parsing anything.
          const split = chunk.text.indexOf("\n\n");
          const breadcrumb = split > 0 && split < 200 ? chunk.text.slice(0, split) : "";
          const rest = split > 0 && split < 200 ? chunk.text.slice(split + 2) : chunk.text;
          const rebuilt = breadcrumb
            ? `${breadcrumb}\n${context}\n\n${rest}`
            : `${context}\n\n${rest}`;

          return admin
            .from("chunks")
            .update({ context, text: rebuilt, embedding: null })
            .eq("id", chunk.id)
            .eq("user_id", userId)
            .then(() => undefined);
        })
      );
    }
  }

  if (costUsd) invalidateSpend(userId);

  const { count: remaining } = await admin
    .from("chunks")
    .select("id, artifacts!inner(kind)", { count: "exact", head: true })
    .eq("user_id", userId)
    .is("context", null)
    .in("artifacts.kind", CONTEXTUAL_KINDS);

  return NextResponse.json(
    {
      contextualized,
      costUsd: Number(costUsd.toFixed(6)),
      remaining: remaining ?? 0,
      errors: errors.slice(0, 3),
    },
    { headers: DEVICE_CORS }
  );
}
