import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Delete a course and everything derived from it.
 *
 * Course selection without deletion is a one-way door: a student who connects
 * the wrong class, or fills their plan with last term's courses, would have no
 * way back. Artifacts, assignments, announcements, chunks, and changes all
 * cascade from the course row; the stored files need removing by hand because
 * object storage has no foreign keys.
 */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const { data: account } = await supabase
    .from("users")
    .select("id")
    .eq("auth_user_id", user.id)
    .single();
  if (!account) {
    return NextResponse.json({ error: "user_not_provisioned" }, { status: 500 });
  }

  // Read through the user-scoped client so RLS confirms ownership before the
  // admin client is used for anything.
  const { data: course } = await supabase
    .from("courses")
    .select("id")
    .eq("id", id)
    .maybeSingle();
  if (!course) {
    return NextResponse.json({ error: "course_not_found" }, { status: 404 });
  }

  const admin = createAdminClient();

  const { data: artifacts } = await admin
    .from("artifacts")
    .select("blob_key")
    .eq("course_id", id)
    .eq("user_id", account.id)
    .not("blob_key", "is", null);

  const keys = (artifacts ?? []).map((a) => a.blob_key as string);
  if (keys.length) {
    // Storage first. An orphaned row is recoverable; an orphaned file is a
    // privacy problem the student cannot see or fix.
    const { error } = await admin.storage.from("artifacts").remove(keys);
    if (error) {
      return NextResponse.json(
        { error: "storage_delete_failed", detail: error.message },
        { status: 500 }
      );
    }
  }

  const { error } = await admin
    .from("courses")
    .delete()
    .eq("id", id)
    .eq("user_id", account.id);

  if (error) {
    return NextResponse.json({ error: "delete_failed", detail: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true, filesRemoved: keys.length });
}
