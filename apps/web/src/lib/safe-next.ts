/**
 * Sanitize a `?next=` destination.
 *
 * `next` rides through sign-in so a detour can resume where it began, which
 * means it arrives from the URL bar and must be treated as hostile. Unfiltered
 * it is a textbook open redirect: /login?next=https://evil.example signs the
 * student in on the real site and then hands them to an attacker, with the
 * trustworthy domain doing the vouching.
 *
 * Only a same-site path survives: it must start with exactly one "/", because
 * "//evil.example" and "/\evil.example" are protocol-relative URLs to a
 * browser, and anything with a scheme is somewhere else entirely. Control
 * characters are rejected rather than stripped; a value that needed stripping
 * was not a navigation target.
 *
 * No `server-only` guard: both the login form (client) and the auth callback
 * (server) read `next`, and both must agree on what is acceptable.
 */
export function safeNextPath(value: string | null | undefined): string | null {
  if (!value) return null;
  if (!value.startsWith("/")) return null;
  if (value.startsWith("//") || value.startsWith("/\\")) return null;
  if (/[\x00-\x1f\x7f]/.test(value)) return null;
  return value;
}
