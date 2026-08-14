import type { MetadataRoute } from "next";

/**
 * The public pages, for search engines. Same list robots.ts allows; a page in
 * one and not the other is a mistake in whichever has fewer.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://usesyla.app";
  const now = new Date();
  return [
    { url: `${base}/`, lastModified: now, priority: 1 },
    { url: `${base}/help`, lastModified: now, priority: 0.8 },
    { url: `${base}/privacy`, lastModified: now, priority: 0.5 },
    { url: `${base}/terms`, lastModified: now, priority: 0.5 },
    { url: `${base}/refunds`, lastModified: now, priority: 0.5 },
    { url: `${base}/docs/agents`, lastModified: now, priority: 0.6 },
  ];
}
