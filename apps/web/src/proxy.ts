import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { attributionFrom } from "@syla/core";
import {
  ATTRIBUTION_COOKIE,
  FUNNEL_COOKIE_OPTIONS,
  VISITOR_COOKIE,
  encodeAttribution,
  newVisitorId,
} from "@/lib/funnel";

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
/**
 * API paths a signed-in but unapproved account may still reach.
 *
 * Deliberately tiny. Someone sitting on the waitlist needs to be able to ask to
 * be let in and to leave, and nothing else.
 */
const OPEN_EXACT = [
  "/api/waitlist",
  "/api/health",
  // Stripe signs its own requests and has no session.
  "/api/billing/webhook",
  // Leaving should never require permission to have arrived. Exact, because
  // listing this as a prefix also opened /api/me/export and /api/me/memory,
  // which is how the first version of this let a pending account export.
  "/api/me",
];

const OPEN_PREFIX = [
  // Client-authenticated, and a pending account holds no grants anyway.
  "/api/oauth/",
  // Both /api/mcp and /api/mcp/[token] check admission themselves, and return
  // the MCP-shaped error a client can actually read.
  "/api/mcp",
];

const openToPending = (pathname: string) =>
  OPEN_EXACT.includes(pathname) || OPEN_PREFIX.some((p) => pathname.startsWith(p));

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
    pathname.startsWith("/terms") ||
    pathname.startsWith("/refunds") ||
    // The generated social cards. Next serves these from `/opengraph-image` and
    // `/twitter-image` with a cache-busting query and *no file extension*, so
    // the matcher's `.png$` exclusion below does not catch them and they arrive
    // here like any other route. Behind auth every scraper that fetched a link
    // to Syla — Discord, iMessage, Slack, X — followed a 307 to the sign-in
    // page and rendered a card with no image, which is the same failure this
    // file already documents for the privacy policy.
    pathname.startsWith("/opengraph-image") ||
    pathname.startsWith("/twitter-image") ||
    pathname.startsWith("/login") ||
    pathname.startsWith("/waitlist") ||
    pathname.startsWith("/pending") ||
    pathname.startsWith("/auth");

  /**
   * Nobody uses the backend until they are on the list.
   *
   * The approval gate was enforced in the places that were obviously expensive:
   * ingest, MCP, OAuth, grants. It was not enforced on the fourteen
   * session-authed API routes, so anyone who signed up with a magic link held a
   * valid session and could reach /api/search, which embeds their query with a
   * paid model, and /api/devices/code, which begins pairing an extension.
   * Row-level security meant they could never see anyone else's data, so this
   * was a spending and capacity question rather than a breach, but it was still
   * a stranger using the service.
   *
   * Enforced here rather than in each route because a per-route check is a
   * thing to remember for every route added afterwards, and the fifteenth one
   * is the one that gets forgotten. This is default-deny: a new API route is
   * covered the moment it exists.
   *
   * Only runs when a session cookie is present, so the extension, the MCP
   * server, and OAuth clients pay nothing for it: they authenticate with bearer
   * tokens and never reach this branch.
   */
  if (user && pathname.startsWith("/api") && !openToPending(pathname)) {
    const admin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false } }
    );
    const { data: account } = await admin
      .from("users")
      .select("access_status")
      .eq("auth_user_id", user.id)
      .maybeSingle();

    if (account?.access_status !== "approved") {
      // JSON with a real status, never a redirect. A client that asked for data
      // and received an HTML sign-in page reports the service as broken rather
      // than as closed, which is the failure mode this file already documents
      // for the unauthenticated case.
      // Not wrapped in `withFunnel`, and it does not need to be: this branch is
      // only reachable on an /api path, and API traffic is deliberately never
      // given a visitor cookie. The extension and the MCP server are not
      // visitors, and attributing a background sync to a campaign would be a
      // lie in the only numbers we plan to spend money on.
      return NextResponse.json(
        { error: "not_admitted", detail: "This Syla account is not currently admitted." },
        { status: 403 }
      );
    }
  }

  /**
   * Identity for the funnel, minted on first arrival.
   *
   * Here rather than in a page, because the person this matters most about has
   * not signed in and may never render a page that could set it: they land,
   * read, and leave. The proxy is the only place that sees every arrival.
   *
   * Two cookies, both first-party and both httpOnly. `syla_v` is a random id
   * and nothing else, answering only "are these two events the same person on
   * this site". `syla_a` holds the creator code from the URL, captured once,
   * because `?ref=` exists for exactly one request and is gone by the time
   * somebody subscribes a week later.
   *
   * Skipped for API traffic. The extension and the MCP server are not visitors,
   * and handing them a cookie would attribute a background sync to a campaign.
   */
  const funnelCookies: { name: string; value: string }[] = [];
  if (!pathname.startsWith("/api") && !pathname.startsWith("/.well-known")) {
    if (!request.cookies.get(VISITOR_COOKIE)) {
      funnelCookies.push({ name: VISITOR_COOKIE, value: newVisitorId() });
    }
    // First touch only. Never overwritten, so the creator who introduced
    // somebody keeps the credit rather than losing it to whatever link they
    // happened to click on the way back.
    if (!request.cookies.get(ATTRIBUTION_COOKIE)) {
      const attribution = attributionFrom(request.nextUrl.searchParams, pathname);
      if (attribution) {
        // base64url, not percent-encoded JSON: `cookies.set` encodes the value
        // itself, so hand-encoding first double-encodes it and the read side
        // silently loses one layer. See lib/funnel.ts.
        funnelCookies.push({ name: ATTRIBUTION_COOKIE, value: encodeAttribution(attribution) });
      }
    }
  }

  /**
   * Applied to whichever response actually leaves, not to the one that happened
   * to exist when they were computed.
   *
   * There are three exits below and two of them build a fresh `NextResponse`,
   * which carries none of the cookies set on the earlier object. Setting them
   * once at the top would silently drop attribution for anyone whose first
   * arrival is a redirect, and the first arrival of somebody who clicked a
   * marketing link into a signed-out dashboard is exactly that.
   */
  const withFunnel = <T extends NextResponse>(res: T): T => {
    for (const cookie of funnelCookies) {
      res.cookies.set(cookie.name, cookie.value, FUNNEL_COOKIE_OPTIONS);
    }
    return res;
  };

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    const next = `${pathname}${request.nextUrl.search}`;
    url.pathname = "/login";
    url.search = "";
    // Preserve the destination so the extension authorize flow survives a
    // sign-in detour instead of dumping the student on the dashboard.
    if (next !== "/home") url.searchParams.set("next", next);
    return withFunnel(NextResponse.redirect(url));
  }

  return withFunnel(response);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|webp)$).*)"],
};
