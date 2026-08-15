import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fail } from "@/lib/errors";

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
    .select("id, blob_key, rendered_pages")
    .eq("course_id", id)
    .eq("user_id", account.id);

  const keys = (artifacts ?? [])
    .filter((a) => a.blob_key)
    .map((a) => a.blob_key as string);
  // Page renders live under deterministic keys, so the rows themselves name
  // every object to remove: pages/{artifactId}/{1..rendered}.png.
  for (const a of artifacts ?? []) {
    const rendered = (a.rendered_pages as number) ?? 0;
    for (let p = 1; p <= rendered; p++) keys.push(`pages/${a.id}/${p}.png`);
  }
  if (keys.length) {
    // Storage first. An orphaned row is recoverable; an orphaned file is a
    // privacy problem the student cannot see or fix.
    const { error } = await admin.storage.from("artifacts").remove(keys);
    if (error) {
      return fail("storage_delete_failed", 500, error, { userId: account.id as string });
    }
  }

  const { error } = await admin
    .from("courses")
    .delete()
    .eq("id", id)
    .eq("user_id", account.id);

  if (error) {
    return fail("delete_failed", 500, error, { userId: account.id as string });
  }

  return NextResponse.json({ deleted: true, filesRemoved: keys.length });
}
