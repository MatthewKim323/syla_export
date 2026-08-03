import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The bytes of one course file, for the student who owns it.
 *
 * Course files are not publicly readable and must not become so: the audit
 * verified they are unreachable with no key, with the anon key, and by the
 * public object path. Only the service role can read the bucket.
 *
 * So this is a two-step. Ownership is checked on the **user-scoped** client,
 * where RLS decides whether this student can see this artifact at all. Only
 * after that does the admin client mint a short-lived signed URL. The admin
 * client never sees an id that has not already passed RLS, which is the whole
 * safety property: a leaked or guessed artifact id gets a 404 rather than a
 * document belonging to somebody else's degree.
 *
 * Redirects rather than streaming. Streaming a 40MB deck through a function
 * pays for the bytes twice and gives up range requests, which is what makes a
 * PDF viewer able to jump to page 40 without downloading pages 1 to 39.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  // RLS does the isolation. A row belonging to another student simply is not
  // visible here, so this returns null and the caller gets a 404.
  const { data: artifact } = await supabase
    .from("artifacts")
    .select("id, blob_key, title, mime")
    .eq("id", id)
    .maybeSingle();

  if (!artifact?.blob_key) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  // Five minutes: long enough to open and read a deck, short enough that a URL
  // copied out of devtools is stale before it is useful.
  const { data: signed, error } = await createAdminClient()
    .storage.from("artifacts")
    .createSignedUrl(artifact.blob_key as string, 300);

  if (error || !signed?.signedUrl) {
    return NextResponse.json({ error: "unavailable" }, { status: 502 });
  }

  return NextResponse.redirect(signed.signedUrl, {
    // The signed URL expires, so the redirect must not outlive it in a cache.
    headers: { "Cache-Control": "private, max-age=240" },
  });
}
