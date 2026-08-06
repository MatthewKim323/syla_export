import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const { error } = await supabase
    .from("users")
    .update({ changes_seen_at: new Date().toISOString() })
    .eq("auth_user_id", user.id);
  if (error) return NextResponse.json({ error: "acknowledgement_failed" }, { status: 500 });
  return NextResponse.json({ ok: true });
}

