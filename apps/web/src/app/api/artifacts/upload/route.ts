import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { buildChunks, CHUNKER_VERSION, detectMath, estimateTokens, isBoilerplateChunk } from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { authenticateDevice, DEVICE_CORS } from "@/lib/device-auth";
import { parseArtifact } from "@/lib/parse";

/**
 * Receive one file's bytes from the extension, store, parse, and chunk it.
 *
 * The extension downloads rather than the server, because the file is behind
 * the student's Canvas session. Canvas sometimes attaches a temporary verifier
 * to file URLs that would let us fetch server-side, but it expires and some
 * institutions disable it, so the session-side download is the only route that
 * works everywhere.
 *
 * Device-token authenticated, therefore service-role, therefore every query
 * filters by userId explicitly.
 */

export const maxDuration = 60;

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: DEVICE_CORS });
}

export async function POST(request: NextRequest) {
  const identity = await authenticateDevice(request);
  if (!identity) {
    return NextResponse.json({ error: "invalid_device" }, { status: 401, headers: DEVICE_CORS });
  }
  const { userId } = identity;

  const artifactId = request.headers.get("x-syla-artifact-id");
  if (!artifactId) {
    return NextResponse.json({ error: "missing_artifact_id" }, { status: 400, headers: DEVICE_CORS });
  }

  const admin = createAdminClient();

  // Ownership check before touching any bytes. This is the line that stops one
  // student's device writing into another student's course.
  const { data: artifact } = await admin
    .from("artifacts")
    .select("id, course_id, title, mime, content_hash, courses(code)")
    .eq("id", artifactId)
    .eq("user_id", userId)
    .maybeSingle();

  if (!artifact) {
    return NextResponse.json({ error: "artifact_not_found" }, { status: 404, headers: DEVICE_CORS });
  }

  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length) {
    return NextResponse.json({ error: "empty_body" }, { status: 400, headers: DEVICE_CORS });
  }

  // Read the size now, not later. pdf.js takes ownership of the underlying
  // ArrayBuffer and detaches it, so after parsing `bytes.length` is 0 and every
  // artifact records a byte_size of zero.
  const byteSize = bytes.length;

  const contentHash = createHash("sha256").update(bytes).digest("hex");

  // Re-syncing an unchanged file must be free. Canvas re-lists everything on
  // every sync, so without this a student pays to re-embed their whole
  // semester twice a day.
  if (artifact.content_hash === contentHash) {
    return NextResponse.json({ status: "unchanged", contentHash }, { headers: DEVICE_CORS });
  }

  const storageKey = `${userId}/${artifactId}`;
  const { error: uploadError } = await admin.storage
    .from("artifacts")
    .upload(storageKey, bytes, {
      contentType: artifact.mime ?? "application/octet-stream",
      upsert: true,
    });

  if (uploadError) {
    await admin
      .from("artifacts")
      .update({ parse_status: "failed", parse_error: `upload: ${uploadError.message}` })
      .eq("id", artifactId);
    return NextResponse.json(
      { error: "upload_failed", detail: uploadError.message },
      { status: 500, headers: DEVICE_CORS }
    );
  }

  // --- parse -------------------------------------------------------------
  let parsed;
  try {
    parsed = await parseArtifact(bytes, artifact.mime);
  } catch (e) {
    await admin
      .from("artifacts")
      .update({
        blob_key: storageKey,
        content_hash: contentHash,
        byte_size: byteSize,
        parse_status: "failed",
        parse_error: (e as Error).message,
      })
      .eq("id", artifactId);
    return NextResponse.json(
      { status: "parse_failed", detail: (e as Error).message },
      { headers: DEVICE_CORS }
    );
  }

  // A scanned PDF is stored and marked, not chunked. OCR is the expensive path
  // and only these files justify it, so identifying them is what keeps that
  // bill selective rather than charging it on every document.
  if (parsed.needsOcr || parsed.pages.length === 0) {
    await admin
      .from("artifacts")
      .update({
        blob_key: storageKey,
        content_hash: contentHash,
        byte_size: byteSize,
        page_count: parsed.pageCount,
        parse_status: "skipped",
        parse_error: parsed.needsOcr ? "no text layer, needs OCR" : "no extractable text",
      })
      .eq("id", artifactId);
    return NextResponse.json(
      { status: parsed.needsOcr ? "needs_ocr" : "empty", pageCount: parsed.pageCount },
      { headers: DEVICE_CORS }
    );
  }

  // --- chunk -------------------------------------------------------------
  // PostgREST types an embedded to-one relation as an array. Normalize both
  // shapes rather than trusting either.
  const embedded = artifact.courses as unknown;
  const courseCode =
    (Array.isArray(embedded)
      ? (embedded[0] as { code?: string | null } | undefined)?.code
      : (embedded as { code?: string | null } | null)?.code) ?? null;

  // Boilerplate never reaches the index. Every exam contributes several
  // scratch-paper pages, and they compete for slots on unrelated queries
  // because they contain words like "graded".
  const chunks = buildChunks(parsed.pages, {
    courseCode,
    artifactTitle: artifact.title,
  }).filter((c) => !isBoilerplateChunk(c.text));

  // Replace rather than merge. Re-parsing a changed file with stale chunks left
  // behind would let retrieval cite text that is no longer in the document.
  await admin.from("chunks").delete().eq("artifact_id", artifactId).eq("user_id", userId);

  if (chunks.length) {
    const { error: chunkError } = await admin.from("chunks").insert(
      chunks.map((c) => ({
        user_id: userId,
        course_id: artifact.course_id,
        artifact_id: artifactId,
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

    if (chunkError) {
      await admin
        .from("artifacts")
        .update({ parse_status: "failed", parse_error: `chunks: ${chunkError.message}` })
        .eq("id", artifactId);
      return NextResponse.json(
        { error: "chunk_failed", detail: chunkError.message },
        { status: 500, headers: DEVICE_CORS }
      );
    }
  }

  await admin
    .from("artifacts")
    .update({
      blob_key: storageKey,
      content_hash: contentHash,
      byte_size: byteSize,
      page_count: parsed.pageCount,
      parse_status: "parsed",
      parse_error: null,
    })
    .eq("id", artifactId);

  return NextResponse.json(
    {
      status: "parsed",
      pageCount: parsed.pageCount,
      chunks: chunks.length,
      tokens: chunks.reduce((n, c) => n + estimateTokens(c.text), 0),
      chunkerVersion: CHUNKER_VERSION,
    },
    { headers: DEVICE_CORS }
  );
}
