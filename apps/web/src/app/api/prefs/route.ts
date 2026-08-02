import { NextResponse, type NextRequest } from "next/server";
import { NotePrefs } from "@syla/core";
import { createClient } from "@/lib/supabase/server";

/**
 * Update how this student wants notes rendered.
 *
 * Runs on the user-scoped client, so RLS is the isolation and there is no
 * user_id in the request body to forge. A preference endpoint that took an id
 * would be an account-takeover surface for the sake of saving one query.
 *
 * Partial by design: the reader flips one control at a time, and sending the
 * whole object back would let a stale tab overwrite a change made in another.
 */
export async function PATCH(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const patch = NotePrefs.partial().safeParse(body);
  if (!patch.success) {
    return NextResponse.json({ error: "invalid_prefs" }, { status: 400 });
  }

  const { data: row } = await supabase
    .from("users")
    .select("id, note_prefs")
    .eq("auth_user_id", user.id)
    .single();
  if (!row) return NextResponse.json({ error: "no_account" }, { status: 404 });

  // Merge rather than replace, then re-validate, so an unknown key from an
  // older client cannot survive into storage and a missing one keeps its
  // default instead of becoming undefined.
  const merged = NotePrefs.parse({ ...(row.note_prefs ?? {}), ...patch.data });

  const { error } = await supabase.from("users").update({ note_prefs: merged }).eq("id", row.id);
  if (error) {
    return NextResponse.json({ error: "could_not_save" }, { status: 500 });
  }

  return NextResponse.json({ prefs: merged });
}
