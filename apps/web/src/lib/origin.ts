import "server-only";
import type { NextRequest } from "next/server";

/**
 * The one origin Syla calls itself.
 *
 * Every deployment on Vercel gets its own permanent hostname on top of the
 * custom domain, and until this existed the OAuth metadata derived its identity
 * from whichever of those served the request. So each deployment advertised
 * itself as its own issuer:
 *
 *   usesyla.app        issuer: https://usesyla.app
 *   syla-e4p39r1pr-…   issuer: https://syla-e4p39r1pr-….vercel.app
 *
 * The original comment said that was deliberate, so a preview deployment would
 * "advertise itself correctly instead of pointing every client at production".
 * That reasoning is right for social-card URLs and wrong for OAuth, because an
 * issuer is not a convenience, it is an identity that clients pin and compare.
 * RFC 8414 requires the issuer to match the URL the metadata was fetched from,
 * and RFC 9728 has the resource identifier play the same role. A student who
 * connects an assistant through a deployment URL gets tokens bound to a
 * hostname that is not the product, indistinguishable from the real thing, and
 * outliving the deploy that created it.
 *
 * The precedence chain matches `app/layout.tsx` so there is one answer to
 * "what is this site called", with one deliberate difference at the end.
 *
 *   1. `NEXT_PUBLIC_SITE_URL` — the canonical domain, set in production.
 *   2. `VERCEL_PROJECT_PRODUCTION_URL` — Vercel's own name for the project's
 *      production domain. Crucially this is *not* the per-deployment alias, so
 *      even an unconfigured deployment points at the real product.
 *   3. The request's own origin.
 *
 * Layout falls back to a hardcoded `usesyla.app` at step 3; this falls back to
 * the request. Hardcoding it here would break local development, where the
 * whole OAuth flow has to resolve to localhost or a client cannot complete it.
 *
 * A malformed value falls through rather than throwing. An origin is read on
 * the discovery path, and a metadata document that 500s is a connection failure
 * whose only symptom is a client reporting that Syla could not be discovered.
 */
function originOf(value: string | undefined | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    // Only the scheme and host. A trailing path would be concatenated into
    // every endpoint below it and produce URLs that resolve to nothing.
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Each candidate is tried in turn, and an unusable one is skipped rather than
 * ending the search.
 *
 * The first version short-circuited on the *presence* of
 * `NEXT_PUBLIC_SITE_URL` and only then parsed it, so a typo in that variable
 * discarded the Vercel fallback too and dropped all the way to the request's
 * own host. That is the precise failure this file exists to prevent, reachable
 * by fat-fingering an environment variable, and it would have been invisible:
 * every response still looks well-formed, it just names the wrong server. An
 * eval caught it, which is the argument for the eval.
 */
function fromEnv(): string | null {
  const candidates = [
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : null,
  ];

  for (const candidate of candidates) {
    const origin = originOf(candidate);
    if (origin) return origin;
  }
  return null;
}

export function canonicalOrigin(request: NextRequest | Request): string {
  return fromEnv() ?? new URL(request.url).origin;
}

/**
 * The site's origin where there is no request to fall back to.
 *
 * Background jobs need this. A cron run composing an unsubscribe link has no
 * incoming request belonging to the student it is mailing, and the link has to
 * survive being read out of an archived email months later, long after any
 * particular deployment hostname is gone.
 *
 * Returns null rather than guessing when the environment says nothing. A caller
 * that cannot build a working unsubscribe link must not send the message at
 * all: an unsubscribe that 404s is worse than none, because it reads as
 * deliberate.
 */
export function siteOrigin(): string | null {
  return fromEnv();
}
