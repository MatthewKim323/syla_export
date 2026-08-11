import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fail } from "@/lib/errors";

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
 *
 * That filter has to be given the right id, and for a while it was not.
 * `supabase.auth.getUser()` returns the *auth* user, whose id is
 * `users.auth_user_id`, while `devices.user_id` references `users.id`. Those
 * are two different uuids that never collide, so the delete matched zero rows
 * on every call and Disconnect returned 404 for everybody. It failed closed, so
 * nobody could revoke anybody else's browser either, which is why it looked
 * like a working control and read as a broken one only to the person using it:
 * a student who lost a laptop had no way to cut it off, and a device token does
 * not expire on its own.
 *
 * Resolving the account row first is what every other session-authenticated
 * route here already does. Doing it the same way is the point.
 */
export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  const admin = createAdminClient();

  const { data: account } = await admin
    .from("users")
    .select("id")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (!account) {
    return NextResponse.json({ error: "user_not_provisioned" }, { status: 500 });
  }

  // Select back so a device belonging to someone else is a 404 rather than a
  // silent success that tells the caller nothing and revokes nothing.
  const { data, error } = await admin
    .from("devices")
    .delete()
    .eq("id", id)
    .eq("user_id", account.id)
    .select("id");

  if (error) {
    return fail("could_not_revoke", 500, error, { userId: account.id as string });
  }
  if (!data?.length) {
    return NextResponse.json({ error: "device_not_found" }, { status: 404 });
  }
  return NextResponse.json({ revoked: true });
}
