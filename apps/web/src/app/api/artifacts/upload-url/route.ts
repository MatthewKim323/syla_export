import { NextResponse, type NextRequest } from "next/server";
import { maxFileBytes, type Tier } from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { authenticateDevice, DEVICE_CORS, enforceDeviceLimit } from "@/lib/device-auth";
import { fail } from "@/lib/errors";

/**
 * Hand the extension a signed URL so it can upload straight to storage.
 *
 * File bytes used to be POSTed through a serverless function, which Vercel caps
 * at 4.5MB. Anything larger was rejected by the platform with a plaintext
 * "Request Entity Too Large" before our code ran, so the extension's
 * res.json() choked on it and reported `Unexpected token 'R'`. Meanwhile the
 * plan advertised 20MB on free and 60MB on Pro. Every lecture PDF between those
 * numbers failed, with an error that named neither the size nor the cause.
 *
 * Uploading directly to storage removes the function from the byte path
 * entirely, so the only ceiling left is the one the plan actually states.
 *
 * The client sends the hash first. An unchanged file is answered here and never
 * uploaded at all, which makes a re-sync of a whole semester cost nothing.
 */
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
  const artifactId = String(body?.artifactId ?? "");
  const byteSize = Number(body?.byteSize ?? 0);
  const contentHash = typeof body?.contentHash === "string" ? body.contentHash : null;

  if (!artifactId) {
    return NextResponse.json({ error: "missing_artifact_id" }, { status: 400, headers: DEVICE_CORS });
  }

  const admin = createAdminClient();

  // Ownership before anything else. This is the line that stops one student's
  // device writing into another student's course.
  const { data: artifact } = await admin
    .from("artifacts")
    .select("id, content_hash")
    .eq("id", artifactId)
    .eq("user_id", userId)
    .maybeSingle();

  if (!artifact) {
    return NextResponse.json({ error: "artifact_not_found" }, { status: 404, headers: DEVICE_CORS });
  }

  // Unchanged since the last sync. Answered without a byte moving.
  if (contentHash && artifact.content_hash === contentHash) {
    return NextResponse.json({ status: "unchanged" }, { headers: DEVICE_CORS });
  }

  const { data: user } = await admin.from("users").select("tier").eq("id", userId).single();
  const limit = maxFileBytes((user?.tier ?? "free") as Tier);

  // Refused before the upload, so an oversized file never occupies a bucket we
  // pay for. The measured size is re-checked after the upload, since this
  // number is only what the client claimed.
  if (byteSize > limit) {
    return NextResponse.json(
      { error: "file_too_large", limitBytes: limit, byteSize },
      { status: 413, headers: DEVICE_CORS }
    );
  }

  const storageKey = `${userId}/${artifactId}`;
  const { data: signed, error } = await admin.storage
    .from("artifacts")
    .createSignedUploadUrl(storageKey, { upsert: true });

  if (error || !signed) {
    return fail("could_not_sign", 500, error ?? new Error("no signed url returned"), {
      headers: DEVICE_CORS,
      userId,
    });
  }

  return NextResponse.json(
    { status: "ready", uploadUrl: signed.signedUrl, path: signed.path, token: signed.token },
    { headers: DEVICE_CORS }
  );
}
