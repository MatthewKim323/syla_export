import { NextResponse, type NextRequest } from "next/server";
import { NotePrefs } from "@syla/core";
import { z } from "zod";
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
/**
 * What the web app may change.
 *
 * Note preferences, plus the pill's appearance. The pill's *enabled* state is
 * absent on purpose: that is reported by the extension from a Chrome
 * permission, and a page that could write it could lie about it.
 */
const Patch = NotePrefs.partial().extend({
  panel: z
    .object({
      accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      position: z.enum(["bottom-right", "bottom-left", "top-right"]),
      collapsed: z.enum(["course", "deadline", "mark"]),
    })
    .partial()
    .optional(),

  /*
   * Whether Syla may email about a class that stopped syncing.
   *
   * A real preference rather than a fact reported by a client, so unlike
   * `pillEnabled` it belongs here. The same value is writable without a session
   * through the unsubscribe link, because somebody reading a message in a mail
   * client cannot be asked to sign in first.
   */
  alertsEnabled: z.boolean().optional(),
});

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

  const patch = Patch.safeParse(body);
  if (!patch.success) {
    return NextResponse.json({ error: "invalid_prefs" }, { status: 400 });
  }

  const { data: row } = await supabase
    .from("users")
    .select("id, note_prefs, panel_prefs")
    .eq("auth_user_id", user.id)
    .single();
  if (!row) return NextResponse.json({ error: "no_account" }, { status: 404 });

  // Merge rather than replace, then re-validate, so an unknown key from an
  // older client cannot survive into storage and a missing one keeps its
  // default instead of becoming undefined.
  const { panel, alertsEnabled, ...noteFields } = patch.data;
  const update: Record<string, unknown> = {};

  if (Object.keys(noteFields).length) {
    update.note_prefs = NotePrefs.parse({ ...(row.note_prefs ?? {}), ...noteFields });
  }
  if (panel) {
    // pillEnabled is deliberately not settable here. It is a fact the extension
    // reports about a Chrome permission, not a preference, and letting the web
    // app write it would let the page claim the pill is on when it is not.
    update.panel_prefs = { ...((row.panel_prefs as object) ?? {}), ...panel };
  }
  if (alertsEnabled !== undefined) {
    update.alerts_enabled = alertsEnabled;
  }
  if (!Object.keys(update).length) {
    return NextResponse.json({ error: "nothing_to_update" }, { status: 400 });
  }

  const { error } = await supabase.from("users").update(update).eq("id", row.id);
  if (error) {
    return NextResponse.json({ error: "could_not_save" }, { status: 500 });
  }

  return NextResponse.json({ saved: Object.keys(update) });
}
