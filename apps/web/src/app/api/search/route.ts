import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { authenticateDevice, DEVICE_CORS } from "@/lib/device-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { retrieve } from "@/lib/retrieval";
import { currentCourseIds } from "@/lib/academic";
import { LIMITS, rateLimit } from "@/lib/rate-limit";

/**
 * Search over a student's course material.
 *
 * Exists mainly so retrieval can be exercised and measured before the MCP
 * server wraps it. Accepts either a signed-in session or a device token, since
 * both the dashboard and tooling need it.
 */

export const maxDuration = 30;

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: DEVICE_CORS });
}

async function resolveUserId(request: NextRequest): Promise<string | null> {
  const device = await authenticateDevice(request);
  if (device) return device.userId;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await supabase
    .from("users")
    .select("id")
    .eq("auth_user_id", user.id)
    .single();
  return data?.id ?? null;
}

export async function POST(request: NextRequest) {
  const userId = await resolveUserId(request);
  if (!userId) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401, headers: DEVICE_CORS });
  }

  let body: { query?: string; courseCode?: string; courseIds?: string[]; limit?: number };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400, headers: DEVICE_CORS });
  }

  // Metered because every call embeds the query, which costs money.
  const gate = rateLimit(`search:${userId}`, LIMITS.search.limit, LIMITS.search.windowMs);
  if (!gate.allowed) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSeconds: gate.retryAfterSeconds },
      { status: 429, headers: { ...DEVICE_CORS, "Retry-After": String(gate.retryAfterSeconds) } }
    );
  }

  const query = (body.query ?? "").trim();
  if (!query) {
    return NextResponse.json({ error: "missing_query" }, { status: 400, headers: DEVICE_CORS });
  }

  // Course scoping is a filter, never a suggestion. Resolving a code to an id
  // here means the caller can say "ECON 10A" without knowing our uuids, and an
  // unmatched code scopes to nothing rather than silently searching everything.
  let courseIds = body.courseIds ?? null;
  if (!courseIds && body.courseCode) {
    const admin = createAdminClient();
    const { data } = await admin
      .from("courses")
      .select("id")
      .eq("user_id", userId)
      .ilike("code", `%${body.courseCode}%`);
    courseIds = (data ?? []).map((c) => c.id as string);
    if (!courseIds.length) {
      return NextResponse.json(
        { error: "course_not_found", courseCode: body.courseCode },
        { status: 404, headers: DEVICE_CORS }
      );
    }
  }
  if (!courseIds && !body.courseCode) {
    courseIds = await currentCourseIds(createAdminClient(), userId);
  }

  const result = await retrieve({
    userId,
    query,
    courseIds,
    limit: Math.min(body.limit ?? 8, 25),
  });

  return NextResponse.json(result, { headers: DEVICE_CORS });
}
