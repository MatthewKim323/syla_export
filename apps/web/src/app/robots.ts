import type { MetadataRoute } from "next";

/**
 * What crawlers may read, which is exactly what strangers may read.
 *
 * The allowlist mirrors lib/public-paths.ts: the marketing surface, legal
 * pages, help, and the developer docs. Everything signed-in is disallowed not
 * because a crawler could get past the proxy, but because a 307 to /login in
 * a search snippet reads as a broken site.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/help", "/privacy", "/terms", "/refunds", "/docs/", "/waitlist", "/login"],
        disallow: ["/api/", "/home", "/courses", "/connections", "/settings", "/changes", "/ops", "/connect", "/authorize", "/oauth/", "/auth/", "/pending"],
      },
    ],
    sitemap: "https://usesyla.app/sitemap.xml",
  };
}
