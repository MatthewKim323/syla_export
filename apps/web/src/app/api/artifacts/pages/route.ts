import { NextResponse, type NextRequest } from "next/server";
import { MAX_INDEXABLE_PAGES } from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { authenticateDevice, DEVICE_CORS, enforceDeviceLimit } from "@/lib/device-auth";

/**
 * Rendered page images, one PNG per request. See docs/PAGES.md.
 *
 * The extension renders each parsed PDF page in the student's own browser and
 * posts it here; view_page serves it back to the model on demand. The server
 * holds one integer of state per artifact (`rendered_pages`, contiguous from
 * page 1) and that single number is what makes the whole pipeline resumable:
 * a sync killed at page 40 of 63 asks GET where things stand and starts at 41,
 * and a replayed upload of a page already counted is a cheap idempotent no-op.
 *
 * Pages must therefore arrive in order. A page beyond rendered+1 is refused
 * with the position, because accepting it would make `rendered_pages` a lie
 * for every page in the gap.
 */

export const maxDuration = 30;

/**
 * A slide page at ~1600px width is typically 60-200KB of PNG; a dense scanned
 * page can reach ~400KB. Above this something is wrong (the extension failed
 * to downscale, or the caller is not the extension).
 */
const MAX_PAGE_BYTES = 600 * 1024;

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: DEVICE_CORS });
}

/**
 * Where rendering stands for a batch of artifacts, so the extension can skip
 * finished documents without re-rendering a byte. ids is a comma-separated
 * list, bounded because the extension asks per-course.
 */
export async function GET(request: NextRequest) {
  const identity = await authenticateDevice(request);
  if (!identity) {
    return NextResponse.json({ error: "invalid_device" }, { status: 401, headers: DEVICE_CORS });
  }

  // ?backlog=1: the server names what is missing. A handful of parsed PDFs
  // whose render counter trails their page count, each with a short-lived
  // signed URL to Syla's own stored copy, so backfill never depends on the
  // file still existing in Canvas. The extension loops until this comes back
  // empty.
  if (request.nextUrl.searchParams.get("backlog") === "1") {
    const admin = createAdminClient();
    const { data: candidates } = await admin
      .from("artifacts")
      .select("id, blob_key, page_count, rendered_pages")
      .eq("user_id", identity.userId)
      .eq("parse_status", "parsed")
      .eq("mime", "application/pdf")
      .not("blob_key", "is", null)
      .gte("page_count", 1)
      .order("ingested_at", { ascending: false, nullsFirst: false })
      .limit(100);

    const gaps = (candidates ?? [])
      .filter((a) => (a.rendered_pages ?? 0) < Math.min(a.page_count ?? 0, MAX_INDEXABLE_PAGES))
      .slice(0, 3);

    const backlog: { artifactId: string; rendered: number; total: number; url: string }[] = [];
    for (const a of gaps) {
      const { data: signed } = await admin.storage
        .from("artifacts")
        .createSignedUrl(a.blob_key as string, 600);
      if (!signed?.signedUrl) continue;
      backlog.push({
        artifactId: a.id as string,
        rendered: a.rendered_pages ?? 0,
        total: Math.min(a.page_count ?? 0, MAX_INDEXABLE_PAGES),
        url: signed.signedUrl,
      });
    }
    return NextResponse.json({ backlog }, { headers: DEVICE_CORS });
  }

  const raw = request.nextUrl.searchParams.get("ids") ?? "";
  const ids = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^[0-9a-f-]{36}$/i.test(s))
    .slice(0, 200);
  if (!ids.length) {
    return NextResponse.json({ pages: {} }, { headers: DEVICE_CORS });
  }

  const admin = createAdminClient();
  const { data: rows } = await admin
    .from("artifacts")
    .select("id, page_count, rendered_pages")
    .eq("user_id", identity.userId)
    .in("id", ids);

  const pages: Record<string, { rendered: number; total: number }> = {};
  for (const row of rows ?? []) {
    const total = Math.min(row.page_count ?? 0, MAX_INDEXABLE_PAGES);
    pages[row.id as string] = { rendered: row.rendered_pages ?? 0, total };
  }
  return NextResponse.json({ pages }, { headers: DEVICE_CORS });
}

export async function POST(request: NextRequest) {
  const identity = await authenticateDevice(request);
  if (!identity) {
    return NextResponse.json({ error: "invalid_device" }, { status: 401, headers: DEVICE_CORS });
  }

  const limited = await enforceDeviceLimit(identity, "artifactWrite");
  if (limited) return limited;

  const artifactId = request.headers.get("x-syla-artifact-id") ?? "";
  const page = Math.floor(Number(request.headers.get("x-syla-page") ?? "0"));
  if (!/^[0-9a-f-]{36}$/i.test(artifactId)) {
    return NextResponse.json({ error: "bad_artifact_id" }, { status: 400, headers: DEVICE_CORS });
  }
  if (!Number.isFinite(page) || page < 1 || page > MAX_INDEXABLE_PAGES) {
    return NextResponse.json({ error: "bad_page" }, { status: 400, headers: DEVICE_CORS });
  }

  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length > MAX_PAGE_BYTES) {
    return NextResponse.json({ error: "page_too_large" }, { status: 413, headers: DEVICE_CORS });
  }
  if (bytes.length < 8 || !PNG_MAGIC.every((b, i) => bytes[i] === b)) {
    return NextResponse.json({ error: "not_png" }, { status: 400, headers: DEVICE_CORS });
  }

  const admin = createAdminClient();
  const { data: artifact } = await admin
    .from("artifacts")
    .select("id, page_count, rendered_pages, parse_status")
    .eq("user_id", identity.userId)
    .eq("id", artifactId)
    .maybeSingle();
  if (!artifact) {
    return NextResponse.json({ error: "artifact_not_found" }, { status: 404, headers: DEVICE_CORS });
  }

  // Only parsed PDFs get renders, and only within the indexed page range: the
  // point is to show the model what a cited page looks like, and citations
  // stop where indexing stopped.
  const total = Math.min(artifact.page_count ?? 0, MAX_INDEXABLE_PAGES);
  if (total < 1 || page > total) {
    return NextResponse.json(
      { error: "page_out_of_range", total },
      { status: 400, headers: DEVICE_CORS }
    );
  }

  const rendered = artifact.rendered_pages ?? 0;
  if (page > rendered + 1) {
    // A gap. Tell the extension where to resume instead of storing a page
    // the counter could never admit to having.
    return NextResponse.json(
      { error: "out_of_order", rendered, next: rendered + 1 },
      { status: 409, headers: DEVICE_CORS }
    );
  }

  const key = `pages/${artifactId}/${page}.png`;
  const { error: uploadError } = await admin.storage
    .from("artifacts")
    .upload(key, bytes, { contentType: "image/png", upsert: true });
  if (uploadError) {
    return NextResponse.json({ error: "storage_failed" }, { status: 500, headers: DEVICE_CORS });
  }

  if (page === rendered + 1) {
    // Guarded advance: two concurrent uploads of the same page both stored
    // identical bytes, but only one moves the counter.
    await admin
      .from("artifacts")
      .update({ rendered_pages: page })
      .eq("id", artifactId)
      .eq("user_id", identity.userId)
      .eq("rendered_pages", rendered);
  }

  return NextResponse.json(
    { stored: true, page, rendered: Math.max(rendered, page), total },
    { headers: DEVICE_CORS }
  );
}
