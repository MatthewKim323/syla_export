import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { forgetStudyHistory } from "@/lib/study";
import { forgetTraces } from "@/lib/capture";

/**
 * Erase study history.
 *
 * A record of what someone kept asking about is theirs, so forgetting is a
 * plain button rather than a support request, and it is a real delete rather
 * than a flag. No confirmation word: unlike account deletion this costs them
 * nothing they cannot rebuild by carrying on using Syla, and putting friction
 * in front of forgetting is the wrong instinct.
 */
export async function DELETE() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const admin = createAdminClient();
  const { data: row } = await admin
    .from("users")
    .select("id")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (!row) return NextResponse.json({ error: "No Syla account." }, { status: 404 });

  // Both tables, one button. Captured retrieval traces hold the same
  // questions from a different angle, and a forget control that leaves half of
  // them behind is a worse lie than not offering one.
  await Promise.all([forgetStudyHistory(row.id as string), forgetTraces(row.id as string)]);
  return NextResponse.json({ ok: true });
}
