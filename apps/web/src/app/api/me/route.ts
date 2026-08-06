import { NextResponse, type NextRequest } from "next/server";
import { limitsFor, type Tier } from "@syla/core";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/** Account, entitlement, and usage. Drives the dashboard and the authorize screen. */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const { data: row } = await supabase
    .from("users")
    .select(
      "id, email, institution, academic_calendar, academic_calendar_confirmed_at, tier, subscription_status, current_period_end"
    )
    .eq("auth_user_id", user.id)
    .single();

  if (!row) {
    return NextResponse.json({ error: "user_not_provisioned" }, { status: 500 });
  }

  const [{ count: courseCount }, { count: deviceCount }] = await Promise.all([
    supabase.from("courses").select("id", { count: "exact", head: true }),
    supabase.from("devices").select("id", { count: "exact", head: true }),
  ]);

  const tier = row.tier as Tier;

  return NextResponse.json({
    email: row.email,
    institution: row.institution,
    academicCalendar: row.academic_calendar,
    academicCalendarConfirmedAt: row.academic_calendar_confirmed_at,
    tier,
    subscriptionStatus: row.subscription_status,
    currentPeriodEnd: row.current_period_end,
    limits: limitsFor(tier),
    usage: {
      courses: courseCount ?? 0,
      devices: deviceCount ?? 0,
    },
  });
}

/**
 * Delete the account and everything derived from it.
 *
 * The published privacy policy promises this, which is reason enough, but it is
 * also the only honest answer to a student who wants out: Syla holds their
 * coursework, and "email us" is not a control.
 *
 * Order matters. Storage objects are removed first, because they are the one
 * thing no foreign key reaches: once the users row is gone, nothing records
 * which objects belonged to it and they would sit in the bucket forever, still
 * containing the student's lecture PDFs.
 *
 * Everything in Postgres then goes with a single delete. Every table carrying a
 * user_id declares `references users(id) on delete cascade`, verified across
 * all migrations, so courses, artifacts, chunks, assignments, announcements,
 * devices, grants, sync runs, and changes all follow the parent row.
 *
 * The auth user goes last. Deleting it first would strand the application row
 * with no way to sign in and no way to finish the deletion.
 */
export async function DELETE(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  // Typed confirmation. Deletion is irreversible and unauthenticated CSRF is
  // not the threat here; an accidental click is.
  const body = await request.json().catch(() => ({}));
  if (body?.confirm !== "DELETE") {
    return NextResponse.json({ error: "confirmation_required" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: row } = await admin
    .from("users")
    .select("id")
    .eq("auth_user_id", user.id)
    .single();
  if (!row) return NextResponse.json({ error: "user_not_provisioned" }, { status: 500 });

  const userId = row.id as string;

  // Storage is keyed by `${userId}/${artifactId}`, so one listing covers every
  // file. Paginated because a full semester runs to hundreds of objects and the
  // default page size would silently leave the rest behind.
  let removedObjects = 0;
  for (let page = 0; page < 50; page++) {
    const { data: files, error } = await admin.storage
      .from("artifacts")
      .list(userId, { limit: 100, offset: 0 });
    if (error) {
      return NextResponse.json(
        { error: "storage_cleanup_failed", detail: error.message },
        { status: 500 }
      );
    }
    if (!files?.length) break;
    const { error: rmError } = await admin.storage
      .from("artifacts")
      .remove(files.map((f) => `${userId}/${f.name}`));
    if (rmError) {
      return NextResponse.json(
        { error: "storage_cleanup_failed", detail: rmError.message },
        { status: 500 }
      );
    }
    removedObjects += files.length;
    // Offset stays at 0 on purpose: the previous page has just been deleted, so
    // the next page of remaining objects is again at the start.
    if (files.length < 100) break;
  }

  const { error: deleteError } = await admin.from("users").delete().eq("id", userId);
  if (deleteError) {
    return NextResponse.json(
      { error: "could_not_delete", detail: deleteError.message },
      { status: 500 }
    );
  }

  // Failing here leaves an auth user with no application data: they can sign in
  // and are re-provisioned as a new empty account. Report it rather than
  // pretending the deletion was clean.
  const { error: authError } = await admin.auth.admin.deleteUser(user.id);
  if (authError) {
    return NextResponse.json(
      { deleted: true, removedObjects, warning: `sign-in record remains: ${authError.message}` },
      { status: 200 }
    );
  }

  return NextResponse.json({ deleted: true, removedObjects });
}
