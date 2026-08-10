import { NextResponse, type NextRequest } from "next/server";
import {
  buildChunks,
  describeDataset,
  detectMath,
  estimateTokens,
  isDelimitedDataset,
  profileDataset,
} from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { authenticateDevice, DEVICE_CORS, enforceDeviceLimit } from "@/lib/device-auth";

/**
 * Index what a dataset *is*, having read only the start of it.
 *
 * Datasets are deliberately excluded from the extraction pipeline: one real
 * course ships 1080MB of csv, a single file is 659MB, and embedding survey rows
 * teaches a course brain nothing. That decision stands. What did not stand was
 * the consequence, which is that fourteen of fifty files in that course simply
 * did not exist as far as Syla was concerned, including every dataset the
 * assignments are about.
 *
 * A dataset's shape is small even when its contents are not. The extension
 * reads the first few tens of kilobytes and stops, sends that here, and this
 * stores a paragraph describing the columns. Across that course it reads about
 * 768KB instead of 1080MB, and no row is ever embedded.
 *
 * The head arrives as text rather than through storage on purpose. It is
 * kilobytes, it is not worth a signed upload round trip, and the file itself
 * is never stored: Syla holds a description of the dataset and Canvas holds the
 * dataset.
 */

/** Generous ceiling on what the extension may send. A head is not a file. */
const MAX_HEAD_CHARS = 256_000;

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: DEVICE_CORS });
}

export async function POST(request: NextRequest) {
  const identity = await authenticateDevice(request);
  if (!identity) {
    return NextResponse.json({ error: "invalid_device" }, { status: 401, headers: DEVICE_CORS });
  }

  const limited = await enforceDeviceLimit(identity, "artifactWrite");
  if (limited) return limited;
  const { userId } = identity;

  const body = await request.json().catch(() => ({}));
  const artifactId = typeof body.artifactId === "string" ? body.artifactId : "";
  const head = typeof body.head === "string" ? body.head.slice(0, MAX_HEAD_CHARS) : "";
  const truncated = body.truncated !== false;

  if (!artifactId || !head) {
    return NextResponse.json({ error: "artifactId and head required" }, { status: 400, headers: DEVICE_CORS });
  }

  const admin = createAdminClient();
  const { data: artifact } = await admin
    .from("artifacts")
    .select("id, course_id, title, mime, byte_size, courses(code)")
    .eq("id", artifactId)
    .eq("user_id", userId)
    .maybeSingle();

  if (!artifact) {
    return NextResponse.json({ error: "not_found" }, { status: 404, headers: DEVICE_CORS });
  }

  const title = artifact.title as string;
  if (!isDelimitedDataset(artifact.mime as string | null, title)) {
    return NextResponse.json({ error: "not_a_dataset" }, { status: 400, headers: DEVICE_CORS });
  }

  const profile = profileDataset({
    head,
    byteSize: (artifact.byte_size as number | null) ?? null,
    truncated,
  });

  if (!profile) {
    // Not a failure. A csv extension on something that is not delimited is
    // common enough, and marking it failed would put a red row on the source
    // browser for a file nothing is wrong with.
    await admin
      .from("artifacts")
      .update({ parse_status: "skipped", parse_error: "not a readable table" })
      .eq("id", artifactId);
    return NextResponse.json({ status: "skipped" }, { headers: DEVICE_CORS });
  }

  const text = describeDataset(title, profile);

  const embedded = artifact.courses as unknown;
  const courseCode =
    (Array.isArray(embedded)
      ? (embedded[0] as { code?: string | null } | undefined)?.code
      : (embedded as { code?: string | null } | null)?.code) ?? null;

  const chunks = buildChunks([{ page: null, text, heading: title }], {
    courseCode,
    artifactTitle: title,
  });

  await admin.from("chunks").delete().eq("artifact_id", artifactId).eq("user_id", userId);

  if (chunks.length) {
    const { error } = await admin.from("chunks").insert(
      chunks.map((c) => ({
        user_id: userId,
        course_id: artifact.course_id,
        artifact_id: artifactId,
        ordinal: c.ordinal,
        text: c.text,
        artifact_title: title,
        heading: c.section,
        page: c.page,
        section: c.section,
        token_count: estimateTokens(c.text),
        math_score: detectMath(c.text).score,
        chunk_source: "body" as const,
      }))
    );
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500, headers: DEVICE_CORS });
    }
  }

  await admin
    .from("artifacts")
    .update({
      // No blob_key and no content_hash: the file was never stored and never
      // fully read, so claiming a hash of it would be a lie that the unchanged
      // check would then believe.
      raw_content: text,
      parse_status: "parsed",
      parse_error: null,
    })
    .eq("id", artifactId);

  return NextResponse.json(
    {
      status: "parsed",
      columns: profile.columns.length,
      rowsSampled: profile.rowsSampled,
      estimatedRows: profile.estimatedRows,
      chunks: chunks.length,
    },
    { headers: DEVICE_CORS }
  );
}
