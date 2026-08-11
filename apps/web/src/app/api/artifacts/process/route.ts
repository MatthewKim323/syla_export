import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { maxFileBytes, type Tier } from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { authenticateDevice, DEVICE_CORS, enforceDeviceLimit } from "@/lib/device-auth";
import { processArtifact } from "@/lib/artifact-process";
import { fail } from "@/lib/errors";

/**
 * Parse a file the extension has already uploaded to storage.
 *
 * The second half of the direct-to-storage path. Nothing is trusted from the
 * client here: the bytes are read back from storage, hashed by us, and measured
 * against the plan again. The signed upload URL proves only that we issued it,
 * not that what arrived is what was promised.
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

  const limited = await enforceDeviceLimit(identity, "artifactWrite");
  if (limited) return limited;
  const { userId } = identity;

  const body = await request.json().catch(() => ({}));
  const artifactId = String(body?.artifactId ?? "");
  if (!artifactId) {
    return NextResponse.json({ error: "missing_artifact_id" }, { status: 400, headers: DEVICE_CORS });
  }

  const admin = createAdminClient();
  const { data: artifact } = await admin
    .from("artifacts")
    .select("id, course_id, title, mime, content_hash, courses(code)")
    .eq("id", artifactId)
    .eq("user_id", userId)
    .maybeSingle();

  if (!artifact) {
    return NextResponse.json({ error: "artifact_not_found" }, { status: 404, headers: DEVICE_CORS });
  }

  const storageKey = `${userId}/${artifactId}`;
  const { data: blob, error: downloadError } = await admin.storage
    .from("artifacts")
    .download(storageKey);

  if (downloadError || !blob) {
    // 409 rather than 500: the object genuinely may not be there yet, which is
    // a client sequencing problem rather than ours.
    return fail("not_uploaded", 409, downloadError ?? new Error("no object at key"), {
      headers: DEVICE_CORS,
      userId,
    });
  }

  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (!bytes.length) {
    return NextResponse.json({ error: "empty_body" }, { status: 400, headers: DEVICE_CORS });
  }

  // Measured, not claimed. The size check at signing time used a number the
  // client supplied, and a client can lie about it.
  const { data: user } = await admin.from("users").select("tier").eq("id", userId).single();
  const limit = maxFileBytes((user?.tier ?? "free") as Tier);
  if (bytes.length > limit) {
    await admin.storage.from("artifacts").remove([storageKey]);
    return NextResponse.json(
      { error: "file_too_large", limitBytes: limit, byteSize: bytes.length },
      { status: 413, headers: DEVICE_CORS }
    );
  }

  const contentHash = createHash("sha256").update(bytes).digest("hex");
  if (artifact.content_hash === contentHash) {
    return NextResponse.json({ status: "unchanged", contentHash }, { headers: DEVICE_CORS });
  }

  const result = await processArtifact(admin, {
    userId,
    artifact: artifact as never,
    bytes,
    contentHash,
    storageKey,
  });

  const status = result.status === "failed" ? 500 : 200;
  return NextResponse.json(result, { status, headers: DEVICE_CORS });
}
