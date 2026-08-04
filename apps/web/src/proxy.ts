import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Session refresh.
 *
 * Next 16 renamed middleware to proxy; the behavior is unchanged. Supabase
 * requires this hop so refreshed auth tokens get written back to the response,
 * because Server Components cannot set cookies themselves.
 *
 * This is an optimistic check only. Real authorization happens in RLS and in
 * each route, never here.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    }
  );

  // Do not remove. This call is what actually performs the refresh.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;

  // Every /api route authenticates itself, by session, device token, or grant
  // token, and returns a real status code. Redirecting an API call to /login
  // turns a 401 into a 307 and an HTML body, which is useless to the extension
  // and was silently breaking uploads. Maintaining an allowlist here meant
  // remembering to update it for every new route; skipping /api wholesale
  // removes the failure mode instead of patching each instance.
  const isPublic =
    // The landing page. It exists to be read by people who have never heard of
    // Syla, so bouncing it to a sign-in form is the one thing it must not do.
    pathname === "/" ||
    pathname.startsWith("/api") ||
    // OAuth discovery. A client that has never seen Syla reads these before it
    // has any way to be signed in, so redirecting them to /login makes the
    // whole flow unreachable: the client gets an HTML login page where it
    // expected JSON and reports Syla as broken with no usable error.
    pathname.startsWith("/.well-known") ||
    // Reached when a connection request could not be trusted. Bouncing that to
    // /login replaces a clear explanation with a confusing one.
    pathname.startsWith("/oauth/error") ||
    // The Chrome Web Store requires the privacy policy to be publicly readable
    // at the URL declared on the listing. Behind auth it redirects a reviewer
    // to /login, which reads as no policy at all and fails review.
    pathname.startsWith("/privacy") ||
    pathname.startsWith("/login") ||
    pathname.startsWith("/waitlist") ||
    pathname.startsWith("/pending") ||
    pathname.startsWith("/auth");

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    const next = `${pathname}${request.nextUrl.search}`;
    url.pathname = "/login";
    url.search = "";
    // Preserve the destination so the extension authorize flow survives a
    // sign-in detour instead of dumping the student on the dashboard.
    if (next !== "/home") url.searchParams.set("next", next);
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|webp)$).*)"],
};
