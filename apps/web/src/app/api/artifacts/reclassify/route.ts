import { NextResponse, type NextRequest } from "next/server";
import { classifyFromContent } from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { authenticateDevice, DEVICE_CORS, enforceDeviceLimit } from "@/lib/device-auth";

/**
 * Re-derive artifact kinds from indexed text.
 *
 * Filename classification put 221 of 343 real artifacts in the wrong bucket,
 * and kind drives authority, so the whole corpus was ranked against a bad
 * signal. This re-runs the content classifier over text we already hold, which
 * means no re-download, no re-parse, and no embedding spend.
 *
 * Idempotent and bounded, so it can be run repeatedly and after any change to
 * the classifier.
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

  const limited = await enforceDeviceLimit(identity, "reclassify");
  if (limited) return limited;
  const { userId } = identity;
  const admin = createAdminClient();

  const { data: artifacts } = await admin
    .from("artifacts")
    .select("id, title, kind, raw_content")
    .eq("user_id", userId)
    .eq("parse_status", "parsed")
    .limit(500);

  const changes: Record<string, number> = {};
  let scanned = 0;

  for (const artifact of artifacts ?? []) {
    // Sample the head of the document. Classification signals (exam headers,
    // syllabus sections, slide layout) all live in the opening pages, and
    // reading the whole thing would be pure cost.
    let sample = (artifact.raw_content as string | null) ?? "";
    if (!sample) {
      const { data: chunks } = await admin
        .from("chunks")
        .select("text")
        .eq("artifact_id", artifact.id)
        .order("ordinal")
        .limit(6);
      sample = (chunks ?? []).map((c) => c.text).join("\n");
    }
    if (!sample) continue;

    scanned += 1;
    const result = classifyFromContent(artifact.title, sample, artifact.kind);
    if (result.kind === artifact.kind) continue;

    const { error } = await admin
      .from("artifacts")
      .update({ kind: result.kind })
      .eq("id", artifact.id)
      .eq("user_id", userId);

    if (!error) {
      const key = `${artifact.kind} -> ${result.kind}`;
      changes[key] = (changes[key] ?? 0) + 1;
    }
  }

  return NextResponse.json({ scanned, changes }, { headers: DEVICE_CORS });
}
