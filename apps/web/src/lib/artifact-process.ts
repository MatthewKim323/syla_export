import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildChunks,
  CHUNKER_VERSION,
  detectMath,
  estimateTokens,
  isBoilerplateChunk,
  isTooLongToIndex,
} from "@syla/core";
import { parseArtifact } from "@/lib/parse";

/**
 * Parse a stored file into chunks.
 *
 * Extracted from the upload route because the bytes no longer arrive through
 * it. Vercel rejects any function payload over 4.5MB with a plaintext
 * "Request Entity Too Large" before our code runs, so a 5MB lecture PDF never
 * reached the server at all while the plan advertised a 60MB ceiling. Files now
 * go straight from the extension to storage, and this reads them back.
 *
 * Same pipeline either way, so the small-file path and the large-file path
 * cannot produce different chunks for the same document.
 */

export interface ArtifactRow {
  id: string;
  course_id: string;
  title: string;
  mime: string | null;
  content_hash: string | null;
  courses?: unknown;
}

export type ProcessResult =
  | { status: "parsed"; pageCount: number; chunks: number; tokens: number; chunkerVersion: number }
  // `too_long` is a book kept as a reference rather than a failure: the file is
  // stored and catalogued, and only its pages are left out of the index.
  | { status: "needs_ocr" | "empty" | "too_long"; pageCount: number }
  | { status: "parse_failed"; detail: string }
  | { status: "failed"; detail: string };

export async function processArtifact(
  admin: SupabaseClient,
  input: {
    userId: string;
    artifact: ArtifactRow;
    bytes: Uint8Array;
    contentHash: string;
    storageKey: string;
  }
): Promise<ProcessResult> {
  const { userId, artifact, bytes, contentHash, storageKey } = input;
  const artifactId = artifact.id;

  // Read the size now, not later. pdf.js takes ownership of the underlying
  // ArrayBuffer and detaches it, so after parsing `bytes.length` is 0 and every
  // artifact records a byte_size of zero.
  const byteSize = bytes.length;

  let parsed;
  try {
    parsed = await parseArtifact(bytes, artifact.mime, artifact.title);
  } catch (e) {
    await admin
      .from("artifacts")
      .update({
        blob_key: storageKey,
        content_hash: contentHash,
        rendered_pages: 0,
        byte_size: byteSize,
        parse_status: "failed",
        parse_error: (e as Error).message,
      })
      .eq("id", artifactId);
    return { status: "parse_failed", detail: (e as Error).message };
  }

  /*
   * A book, not teaching material.
   *
   * Same treatment datasets already get, and for the same reason: the artifact
   * row survives so an assistant can tell a student their course has Weisberg's
   * Applied Linear Regression, and not one of its 370 pages is embedded.
   *
   * Both halves of the argument are real, and the second is the stronger one.
   * The two textbooks in the measured corpus were 721 chunks, 15.3% of the
   * whole index, from 2 files out of 311. They also put 405 pages of a
   * regression textbook into competition with the professor's own slides on
   * every search, and answering from the professor is the entire promise.
   */
  if (isTooLongToIndex(parsed.pageCount)) {
    await admin
      .from("artifacts")
      .update({
        blob_key: storageKey,
        content_hash: contentHash,
        rendered_pages: 0,
        byte_size: byteSize,
        page_count: parsed.pageCount,
        parse_status: "skipped",
        parse_error: `${parsed.pageCount} pages: kept as a reference, not searchable`,
      })
      .eq("id", artifactId);
    return { status: "too_long", pageCount: parsed.pageCount };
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
        rendered_pages: 0,
        byte_size: byteSize,
        page_count: parsed.pageCount,
        parse_status: "skipped",
        parse_error: parsed.needsOcr ? "no text layer, needs OCR" : "no extractable text",
      })
      .eq("id", artifactId);
    return {
      status: parsed.needsOcr ? "needs_ocr" : "empty",
      pageCount: parsed.pageCount,
    };
  }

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
      return { status: "failed", detail: chunkError.message };
    }
  }

  await admin
    .from("artifacts")
    .update({
      blob_key: storageKey,
      content_hash: contentHash,
      byte_size: byteSize,
      page_count: parsed.pageCount,
      // The document's bytes changed, so every stored render now shows a
      // stale page. Resetting the counter is what un-serves them: view_page
      // refuses past rendered_pages, and the next sync re-renders from 1,
      // overwriting old objects in place under the same keys.
      rendered_pages: 0,
      parse_status: "parsed",
      parse_error: null,
    })
    .eq("id", artifactId);

  return {
    status: "parsed",
    pageCount: parsed.pageCount,
    chunks: chunks.length,
    tokens: chunks.reduce((n, c) => n + estimateTokens(c.text), 0),
    chunkerVersion: CHUNKER_VERSION,
  };
}
