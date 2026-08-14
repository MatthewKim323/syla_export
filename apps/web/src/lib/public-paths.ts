/**
 * Which paths are readable without a session.
 *
 * Lives apart from `proxy.ts` so it can be tested without standing up the
 * middleware, Supabase, or a request. That matters more here than the size of
 * the file suggests: this exact rule has now been wrong three times, and every
 * time the symptom was the same and invisible from inside the product.
 *
 *   1. The privacy policy 307'd to /login, which reads to a Chrome Web Store
 *      reviewer as no policy at all, and fails review.
 *   2. The generated social cards 307'd, so every link to Syla shared on
 *      Discord, iMessage, Slack or X rendered a card with no image.
 *   3. The agent documentation 307'd, so the page a developer is sent to in
 *      order to decide whether Syla is worth paying for demanded an account
 *      first.
 *
 * The pattern connecting them: everything here is a page whose entire audience
 * is people who are *not signed in yet*. Signed-in users never notice, so
 * nobody catches these by using the product. They are caught by a test or by a
 * stranger who does not tell you.
 *
 * When adding a page, ask who reads it before they have an account. If the
 * answer is anybody, it belongs in this list and in the eval beside it.
 */

/** Path prefixes served to anyone. Matched with `startsWith`. */
export const PUBLIC_PREFIXES = [
  /*
   * Every /api route authenticates itself, by session, device token or grant
   * token, and returns a real status code. Redirecting an API call to /login
   * turns a 401 into a 307 with an HTML body, which is useless to the extension
   * and was silently breaking uploads. An allowlist here would have to be
   * updated for every new route; skipping /api wholesale removes the failure
   * mode rather than patching each instance.
   */
  "/api",
  /*
   * OAuth discovery. A client that has never seen Syla reads these before it
   * has any way to be signed in, so gating them makes the whole connection flow
   * unreachable: the client gets a login page where it expected JSON, and
   * reports Syla as broken with no usable error.
   */
  "/.well-known",
  // Reached when a connection request could not be trusted. Bouncing that to
  // /login replaces a clear explanation with a confusing one.
  "/oauth/error",
  // Required to be publicly readable at the URL declared on the store listing.
  "/privacy",
  "/terms",
  "/refunds",
  // Developer documentation for the agent API. Has to be linkable from a
  // README, a forum answer, or anywhere else that sends somebody here.
  "/docs",
  // The help page. Half its audience has no account yet and is deciding
  // whether to trust the thing; a help page behind a login answers nobody.
  "/help",
  /*
   * Next serves these with a cache-busting query and *no file extension*, so
   * the proxy matcher's `.png$` exclusion does not catch them and they arrive
   * like any other route.
   */
  "/opengraph-image",
  "/twitter-image",
  // Crawl surface. A robots.txt that 307s to a sign-in form tells search
  // engines the site is broken, in the one file whose whole audience is bots.
  "/robots.txt",
  "/sitemap.xml",
  /*
   * Reached from a link in an email, by somebody who has just asked us to stop
   * emailing them. Answering that with a sign-in form would be both rude and
   * unconvincing, and the whole point of an unsubscribe is that it works from a
   * client with no session, no JavaScript and no images.
   */
  "/unsubscribe",
  // The way in, and the two rooms you wait in before you are let through.
  "/login",
  "/waitlist",
  "/pending",
  "/auth",
] as const;

/**
 * True when `pathname` is served without a session.
 *
 * Matched on whole segments, not on characters. A plain `startsWith` made
 * `/apikeys` public because `/api` is, and `/docsecret` public because `/docs`
 * is — a route that has never existed, granted access nobody asked for, on the
 * day somebody happens to name one that way. The failure is silent and the page
 * looks fine to whoever built it.
 *
 * The landing page is matched exactly, because `/` as a prefix would make the
 * entire site public.
 */
export function isPublicPath(pathname: string): boolean {
  // It exists to be read by people who have never heard of Syla, so bouncing it
  // to a sign-in form is the one thing it must not do.
  if (pathname === "/") return true;
  return PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}
