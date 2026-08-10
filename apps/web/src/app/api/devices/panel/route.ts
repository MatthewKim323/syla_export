import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { authenticateDevice, DEVICE_CORS, enforceDeviceLimit } from "@/lib/device-auth";
import { loadChangeDigest } from "@/lib/changes";

/**
 * Everything the in-page panel needs, in one round trip.
 *
 * The panel sits on top of someone else's application and re-renders whenever
 * that application navigates, so it cannot afford four requests. Courses, the
 * active one, assignments to work on, preferences, and sync freshness all come
 * back together.
 */

/**
 * How salient a change must be to reach the toolbar badge.
 *
 * Higher than the dashboard's bar on purpose. The dashboard is a place someone
 * chose to look, so a low-stakes edit costs them a glance. The badge interrupts,
 * and a badge that fires for a reworded rubric line is one people learn to
 * dismiss without reading, which spends the attention that a moved exam needed.
 */
const PANEL_SALIENCE = 0.5;

/** Display only. Validated so a malformed value cannot reach the page. */
const POSITIONS = new Set(["bottom-right", "bottom-left", "top-right"]);
const COLLAPSED = new Set(["course", "deadline", "mark"]);

function cleanPrefs(raw: unknown): Record<string, string> {
  const p = (raw ?? {}) as Record<string, unknown>;
  const out: Record<string, string> = {};

  // Hex only, and normalised. This value is written straight into a stylesheet
  // inside the page, so anything that is not a colour has no business reaching
  // it: `red; behavior: url(...)` is a stylesheet injection, not a preference.
  const accent = typeof p.accent === "string" ? p.accent.trim() : "";
  if (/^#[0-9a-fA-F]{6}$/.test(accent)) out.accent = accent.toLowerCase();

  if (typeof p.position === "string" && POSITIONS.has(p.position)) out.position = p.position;
  if (typeof p.collapsed === "string" && COLLAPSED.has(p.collapsed)) out.collapsed = p.collapsed;

  // Reported by the extension, not chosen by the student. Whether the pill is
  // actually running depends on a Chrome host permission that only the
  // extension can see, so the web app cannot work it out and must be told.
  // Absent means no extension has reported yet, which is different from off.
  if (p.pillEnabled === "on" || p.pillEnabled === "off") out.pillEnabled = p.pillEnabled;
  return out;
}

const codeOf = (row: { courses?: unknown }): string | null => {
  const c = row.courses as unknown;
  return (
    (Array.isArray(c) ? (c[0] as { code?: string })?.code : (c as { code?: string } | null)?.code) ??
    null
  );
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: DEVICE_CORS });
}

export async function GET(request: NextRequest) {
  const identity = await authenticateDevice(request);
  if (!identity) {
    return NextResponse.json({ error: "invalid_device" }, { status: 401, headers: DEVICE_CORS });
  }
  const { userId } = identity;

  // Five queries a call, and the panel re-renders whenever the page underneath
  // it navigates. Bounded so a tab loop cannot turn browsing into load.
  const limited = await enforceDeviceLimit(identity, "deviceState");
  if (limited) return limited;

  const admin = createAdminClient();
  const now = new Date().toISOString();

  const [{ data: user }, { data: courses }, { data: upcoming }, digest] = await Promise.all([
    admin
      .from("users")
      .select("active_course_id, active_assignment_id, panel_prefs, changes_seen_at")
      .eq("id", userId)
      .single(),
    admin
      .from("courses")
      .select("id, code, name, last_synced_at")
      .eq("user_id", userId)
      .order("code"),
    admin
      .from("assignments")
      .select("id, title, due_at, course_id, courses(code)")
      .eq("user_id", userId)
      .is("submitted_at", null)
      .not("due_at", "is", null)
      .gte("due_at", now)
      .order("due_at")
      .limit(8),
    // Seven days rather than the dashboard's longer window. The panel is a
    // glance, and a change from a fortnight ago has either been acted on or
    // stopped mattering.
    loadChangeDigest({ userId, days: 7 }).catch(() => null),
  ]);

  // A finished term has nothing upcoming, and an empty dropdown is a dead end.
  // Falling back to the most recent dated work means there is always something
  // to pick up, which is also what a student revising over a break wants.
  let assignments = upcoming ?? [];
  if (!assignments.length) {
    const { data: recent } = await admin
      .from("assignments")
      .select("id, title, due_at, course_id, courses(code)")
      .eq("user_id", userId)
      .not("due_at", "is", null)
      .lt("due_at", now)
      .order("due_at", { ascending: false })
      .limit(8);
    assignments = recent ?? [];
  }

  const lastSynced =
    (courses ?? [])
      .map((c) => c.last_synced_at as string | null)
      .filter(Boolean)
      .sort()
      .at(-1) ?? null;

  const first = (upcoming ?? [])[0];

  // What the badge counts. Only changes worth interrupting someone over, and
  // only ones they have not already acknowledged: a badge that counts every
  // reworded instruction is a badge people learn to ignore, and the day it
  // means something is the day it gets dismissed with the rest.
  const seenAt = (user?.changes_seen_at as string | null) ?? null;
  const changeEvents = (digest?.events ?? []).filter(
    (e) => e.salience >= PANEL_SALIENCE && (!seenAt || e.detectedAt > seenAt)
  );

  return NextResponse.json(
    {
      signedIn: true,
      activeCourseId: user?.active_course_id ?? null,
      activeAssignmentId: user?.active_assignment_id ?? null,
      prefs: cleanPrefs(user?.panel_prefs),
      courses: (courses ?? []).map((c) => ({
        id: c.id,
        code: c.code ?? c.name,
        lastSyncedAt: c.last_synced_at,
      })),
      assignments: assignments.map((a) => ({
        id: a.id,
        title: a.title,
        dueAt: a.due_at,
        courseId: a.course_id,
        course: codeOf(a),
      })),
      nextDeadline: first
        ? { id: first.id, title: first.title, dueAt: first.due_at, course: codeOf(first) }
        : null,
      lastSyncedAt: lastSynced,
      changes: changeEvents.slice(0, 5).map((e) => ({
        kind: e.kind,
        headline: e.headline,
        detail: e.detail,
        course: e.courseCode,
        url: e.htmlUrl,
        at: e.detectedAt,
      })),
      // Counted before the slice, so "3 more" is honest rather than the count
      // of what happened to fit.
      unseenChanges: changeEvents.length,
    },
    { headers: DEVICE_CORS }
  );
}

/**
 * Update what the student is working on, or how the panel looks.
 *
 * Every field is optional and applied only when present, so the panel can send
 * one change without restating the rest of its state.
 */
export async function PUT(request: NextRequest) {
  const identity = await authenticateDevice(request);
  if (!identity) {
    return NextResponse.json({ error: "invalid_device" }, { status: 401, headers: DEVICE_CORS });
  }
  const { userId } = identity;

  const limited = await enforceDeviceLimit(identity, "deviceState");
  if (limited) return limited;

  const body = await request.json().catch(() => ({}));
  const admin = createAdminClient();
  const patch: Record<string, unknown> = {};

  if ("courseId" in body) {
    const courseId = body.courseId ? String(body.courseId) : null;
    // Ownership check. Without it a guessed uuid would scope this student's
    // answers to another student's course, and every tool trusts this value as
    // a filter downstream.
    if (courseId) {
      const { data: owned } = await admin
        .from("courses")
        .select("id")
        .eq("id", courseId)
        .eq("user_id", userId)
        .maybeSingle();
      if (!owned) {
        return NextResponse.json(
          { error: "course_not_found" },
          { status: 404, headers: DEVICE_CORS }
        );
      }
    }
    patch.active_course_id = courseId;
    patch.active_course_set_at = new Date().toISOString();
    // Choosing a course by hand abandons whatever assignment was active,
    // rather than leaving a task from a different class attached to it.
    if (!("assignmentId" in body)) patch.active_assignment_id = null;
  }

  if ("assignmentId" in body) {
    const assignmentId = body.assignmentId ? String(body.assignmentId) : null;
    if (assignmentId) {
      const { data: owned } = await admin
        .from("assignments")
        .select("id, course_id")
        .eq("id", assignmentId)
        .eq("user_id", userId)
        .maybeSingle();
      if (!owned) {
        return NextResponse.json(
          { error: "assignment_not_found" },
          { status: 404, headers: DEVICE_CORS }
        );
      }
      // Working on an assignment implies working in its course. Setting both
      // together stops them disagreeing, which would scope retrieval to one
      // course while the panel names a task from another.
      patch.active_course_id = owned.course_id;
      patch.active_course_set_at = new Date().toISOString();
    }
    patch.active_assignment_id = assignmentId;
  }

  // Acknowledging what changed. Stamped server-side rather than taking a time
  // from the client, so a device with a wrong clock cannot mark future changes
  // as already read and hide them permanently.
  if (body.seenChanges === true) {
    patch.changes_seen_at = new Date().toISOString();
  }

  if ("prefs" in body) {
    const { data: current } = await admin
      .from("users")
      .select("panel_prefs")
      .eq("id", userId)
      .single();
    // Merged, not replaced, so changing the accent does not wipe the position.
    patch.panel_prefs = { ...cleanPrefs(current?.panel_prefs), ...cleanPrefs(body.prefs) };
  }

  if (!Object.keys(patch).length) {
    return NextResponse.json({ error: "nothing_to_update" }, { status: 400, headers: DEVICE_CORS });
  }

  const { error } = await admin.from("users").update(patch).eq("id", userId);
  if (error) {
    return NextResponse.json(
      { error: "could_not_update", detail: error.message },
      { status: 500, headers: DEVICE_CORS }
    );
  }
  return NextResponse.json({ ok: true }, { headers: DEVICE_CORS });
}
