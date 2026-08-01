import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { generatePairingCode, PAIRING_CODE_TTL_MS } from "@/lib/tokens";

/** Mint a pairing code for the signed-in student to type into the extension. */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const { data: row, error: userError } = await supabase
    .from("users")
    .select("id")
    .eq("auth_user_id", user.id)
    .single();

  if (userError || !row) {
    return NextResponse.json({ error: "user_not_provisioned" }, { status: 500 });
  }

  const code = generatePairingCode();
  const expiresAt = new Date(Date.now() + PAIRING_CODE_TTL_MS);

  // Service role: the /api/devices/pair side has no session to satisfy RLS, so
  // both ends of this handshake go through the admin client and filter by
  // user_id explicitly.
  const admin = createAdminClient();
  const { error } = await admin.from("pairing_codes").insert({
    code,
    user_id: row.id,
    expires_at: expiresAt.toISOString(),
  });

  if (error) {
    return NextResponse.json({ error: "could_not_create_code" }, { status: 500 });
  }

  return NextResponse.json({ code, expiresAt: expiresAt.toISOString() });
}
