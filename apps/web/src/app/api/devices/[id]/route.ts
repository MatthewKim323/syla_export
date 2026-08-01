import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Disconnect a browser from the Syla site.
 *
 * The extension can revoke itself through DELETE /api/devices/me, but that
 * requires still having the browser. This is the path that matters when you no
 * longer do: a laptop left in a library, a shared machine, a device you have
 * simply stopped using.
 *
 * Session-authenticated rather than device-authenticated, and ownership is
 * checked in the delete itself. Filtering on user_id in the same statement is
 * what stops one student revoking another's browser by guessing a uuid.
 */
export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  const admin = createAdminClient();
  // Select back so a device belonging to someone else is a 404 rather than a
  // silent success that tells the caller nothing and revokes nothing.
  const { data, error } = await admin
    .from("devices")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id)
    .select("id");

  if (error) {
    return NextResponse.json({ error: "could_not_revoke", detail: error.message }, { status: 500 });
  }
  if (!data?.length) {
    return NextResponse.json({ error: "device_not_found" }, { status: 404 });
  }
  return NextResponse.json({ revoked: true });
}
