import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { cleanSourcePrefs } from "@/lib/source-prefs";

const Patch = z.object({
  source: z.literal("canvas"),
  enabled: z.boolean(),
});

/** Pause or resume an academic source without removing anything it created. */
export async function PATCH(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  const parsed = Patch.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_connection_preference" }, { status: 400 });
  }

  const [{ data: row }, { data: sourceRow }] = await Promise.all([
    supabase.from("users").select("id").eq("auth_user_id", user.id).single(),
    supabase
      .from("users")
      .select("source_prefs")
      .eq("auth_user_id", user.id)
      .maybeSingle(),
  ]);
  if (!row) return NextResponse.json({ error: "no_account" }, { status: 404 });

  const prefs = cleanSourcePrefs(sourceRow?.source_prefs);
  prefs.canvas.enabled = parsed.data.enabled;

  const { error } = await supabase.from("users").update({ source_prefs: prefs }).eq("id", row.id);
  if (error) {
    return NextResponse.json({ error: "could_not_save" }, { status: 500 });
  }

  return NextResponse.json({ source: "canvas", enabled: prefs.canvas.enabled });
}
