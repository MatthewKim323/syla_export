/**
 * What a stranger can read.
 *
 * This rule has been wrong three times, and each time the damage was done to
 * somebody who never reported it: a store reviewer who saw a login form where
 * the privacy policy should be, a link shared on Discord that rendered a blank
 * card, a developer sent to documentation that demanded an account first.
 *
 * The reason it keeps happening is that nobody signed in can see it. This suite
 * is the substitute for that missing feedback.
 *
 *   pnpm --filter web eval:public-paths
 */
import { isPublicPath, PUBLIC_PREFIXES } from "../src/lib/public-paths";

let failures = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

console.log("\nReadable without an account");
{
  // The landing page, matched exactly. As a prefix it would make the entire
  // site public, which is the one mistake in this file that is not recoverable.
  check("the landing page", isPublicPath("/"));

  // Each of these is a page whose whole audience is people who have no account
  // yet, named individually so deleting one from the list fails here.
  check("the privacy policy, which the Chrome Web Store fetches", isPublicPath("/privacy"));
  check("terms", isPublicPath("/terms"));
  check("refunds", isPublicPath("/refunds"));
  check("the agent documentation", isPublicPath("/docs/agents"));
  check("the help page, read by people deciding whether to trust Syla", isPublicPath("/help"));
  check("robots.txt, whose whole audience is bots", isPublicPath("/robots.txt"));
  check("and the sitemap it points at", isPublicPath("/sitemap.xml"));
  check("and anything else under /docs", isPublicPath("/docs/whatever-ships-next"));

  // Read by a client that has never seen Syla, before it can possibly be signed
  // in. Gated, the entire ChatGPT and Claude connection flow is unreachable.
  check("OAuth discovery", isPublicPath("/.well-known/oauth-protected-resource"));
  check("authorization server metadata", isPublicPath("/.well-known/oauth-authorization-server"));

  // Served with no file extension, so the proxy matcher's image exclusion does
  // not catch them and they arrive here like any other route.
  // Verified against the build manifest: the routes are exactly these, and
  // Next's cache-buster is a query string, which is not part of a pathname.
  check("the social cards", isPublicPath("/opengraph-image") && isPublicPath("/twitter-image"));

  // Every API route authenticates itself and returns a real status code. Behind
  // the redirect, a 401 becomes a 307 with an HTML body, which broke extension
  // uploads silently.
  check("the whole API, which authenticates itself", isPublicPath("/api/mcp"));
  check("including ingest", isPublicPath("/api/artifacts"));

  // Clicked from an archived email months later, by somebody who is not signed
  // in and has just asked to be left alone.
  check("the unsubscribe confirmation", isPublicPath("/unsubscribe"));
  check("the way in", isPublicPath("/login"));
  check("and the rooms you wait in", isPublicPath("/waitlist") && isPublicPath("/pending"));
  check("the auth callback", isPublicPath("/auth/callback"));
  check("a failed connection's explanation", isPublicPath("/oauth/error"));
}

console.log("\nStill behind the door");
{
  /*
   * The other half, and the half that actually matters. A test that only
   * asserts things are public passes just as happily when everything is.
   */
  check("the dashboard", !isPublicPath("/home"));
  check("courses", !isPublicPath("/courses/abc-123"));
  check("connections, which lists a student's tokens", !isPublicPath("/connections"));
  check("settings", !isPublicPath("/settings"));
  check("billing", !isPublicPath("/settings/plan"));
  check("the ops console", !isPublicPath("/ops"));
  check("the OAuth consent screen, which needs to know who you are", !isPublicPath("/oauth/consent"));

  /*
   * The sharp edge. `/docs` being public must not make a route that merely
   * begins with those characters public too — a plain `startsWith` did exactly
   * that, and would have handed out access on the day somebody named a route
   * `/apikeys`.
   */
  check("a path that only looks like docs", !isPublicPath("/docsecret"));
  check("or like the API", !isPublicPath("/apikeys"));
  check("or like the login page", !isPublicPath("/loginas"));
  check("but real children still pass", isPublicPath("/api/mcp") && isPublicPath("/docs/agents"));
}

console.log("\nThe list itself");
{
  /*
   * Widened deliberately. `as const` makes the entries a literal union, so
   * TypeScript can prove the two checks below are unfalsifiable *today* and
   * rejects them as unintentional comparisons. They are not: they guard the
   * edit where somebody adds "/" to the list, which would make every route on
   * the site public. Losing the guard to satisfy the compiler would remove the
   * check exactly where it earns its place.
   */
  const entries: readonly string[] = PUBLIC_PREFIXES;

  check("no entry is a bare slash", entries.every((p) => p !== "/"));
  check("every entry is rooted", entries.every((p) => p.startsWith("/")));
  check("and none has a trailing slash", entries.every((p) => p === "/" || !p.endsWith("/")));
  check("there are no duplicates", new Set(entries).size === entries.length);
}

console.log(failures ? `\n${failures} check(s) failed\n` : "\nAll checks passed\n");
process.exit(failures ? 1 : 0);
