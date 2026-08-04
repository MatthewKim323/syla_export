import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Magic-link landing. @supabase/ssr uses PKCE, so the emailed link carries a
 * `code` that we exchange for a session here.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = searchParams.get("next") ?? "/home";

  // No code means this arrived on the implicit flow, where the tokens are in
  // the URL fragment and therefore never reach the server. Fragments survive
  // redirects, so hand off to a client page that can actually read them.
  if (!code) {
    const complete = new URL("/auth/complete", origin);
    if (next !== "/") complete.searchParams.set("next", next);
    return NextResponse.redirect(complete);
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent(error.message)}`
    );
  }

  return NextResponse.redirect(`${origin}${next}`);
}
