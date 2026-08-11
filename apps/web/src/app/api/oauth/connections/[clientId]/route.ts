import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fail } from "@/lib/errors";

/**
 * Disconnect an assistant.
 *
 * Revokes every token this client holds for this student, access and refresh
 * alike. The refresh token matters most: leaving it alive would let the client
 * mint a fresh access token minutes after being "disconnected", which is the
 * kind of revocation that is worse than none because it looks like it worked.
 *
 * Takes effect on the assistant's next request rather than mid-conversation,
 * which is as immediate as a stateless bearer token allows.
 */
export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ clientId: string }> }
) {
  const { clientId } = await context.params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  const admin = createAdminClient();
  const { data: row } = await admin
    .from("users")
    .select("id")
    .eq("auth_user_id", user.id)
    .single();
  if (!row) return NextResponse.json({ error: "user_not_provisioned" }, { status: 500 });

  const { data, error } = await admin
    .from("oauth_tokens")
    .update({ revoked_at: new Date().toISOString() })
    // Scoped by user as well as client: without it, a guessed client id would
    // disconnect that assistant for everyone using it.
    .eq("user_id", row.id)
    .eq("client_id", clientId)
    .is("revoked_at", null)
    .select("id");

  if (error) {
    return fail("could_not_revoke", 500, error, { userId: row.id as string });
  }
  return NextResponse.json({ revoked: data?.length ?? 0 });
}
