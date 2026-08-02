import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { authenticateDevice, DEVICE_CORS } from "@/lib/device-auth";

/**
 * Everything the in-page panel needs, in one round trip.
 *
 * The panel sits on top of someone else's application and re-renders whenever
 * that application navigates, so it cannot afford four requests. Courses, the
 * active one, the next deadline, and sync freshness all come back together.
 */
export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: DEVICE_CORS });
}

export async function GET(request: NextRequest) {
  const identity = await authenticateDevice(request);
  if (!identity) {
    return NextResponse.json({ error: "invalid_device" }, { status: 401, headers: DEVICE_CORS });
  }
  const { userId } = identity;
  const admin = createAdminClient();

  const [{ data: user }, { data: courses }, { data: due }] = await Promise.all([
    admin.from("users").select("active_course_id").eq("id", userId).single(),
    admin
      .from("courses")
      .select("id, code, name, last_synced_at")
      .eq("user_id", userId)
      .order("code"),
    admin
      .from("assignments")
      .select("title, due_at, course_id, courses(code)")
      .eq("user_id", userId)
      .is("submitted_at", null)
      .gte("due_at", new Date().toISOString())
      .order("due_at")
      .limit(1),
  ]);

  const next = due?.[0];
  const lastSynced = (courses ?? [])
    .map((c) => c.last_synced_at as string | null)
    .filter(Boolean)
    .sort()
    .at(-1) ?? null;

  return NextResponse.json(
    {
      signedIn: true,
      activeCourseId: user?.active_course_id ?? null,
      courses: (courses ?? []).map((c) => ({
        id: c.id,
        code: c.code ?? c.name,
        lastSyncedAt: c.last_synced_at,
      })),
      nextDeadline: next
        ? {
            title: next.title,
            dueAt: next.due_at,
            course:
              (Array.isArray(next.courses)
                ? (next.courses[0] as { code?: string })?.code
                : (next.courses as { code?: string } | null)?.code) ?? null,
          }
        : null,
      lastSyncedAt: lastSynced,
    },
    { headers: DEVICE_CORS }
  );
}

/** Set, or clear, the course the student is working in. */
export async function PUT(request: NextRequest) {
  const identity = await authenticateDevice(request);
  if (!identity) {
    return NextResponse.json({ error: "invalid_device" }, { status: 401, headers: DEVICE_CORS });
  }
  const { userId } = identity;

  const body = await request.json().catch(() => ({}));
  const courseId = body?.courseId ? String(body.courseId) : null;

  const admin = createAdminClient();

  // Ownership check. Without it a guessed uuid would scope this student's
  // answers to another student's course, and every tool downstream trusts
  // this value as a filter.
  if (courseId) {
    const { data: owned } = await admin
      .from("courses")
      .select("id")
      .eq("id", courseId)
      .eq("user_id", userId)
      .maybeSingle();
    if (!owned) {
      return NextResponse.json({ error: "course_not_found" }, { status: 404, headers: DEVICE_CORS });
    }
  }

  const { error } = await admin
    .from("users")
    .update({ active_course_id: courseId, active_course_set_at: new Date().toISOString() })
    .eq("id", userId);

  if (error) {
    return NextResponse.json(
      { error: "could_not_set", detail: error.message },
      { status: 500, headers: DEVICE_CORS }
    );
  }
  return NextResponse.json({ activeCourseId: courseId }, { headers: DEVICE_CORS });
}
