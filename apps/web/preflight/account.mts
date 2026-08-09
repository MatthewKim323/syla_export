/**
 * Which account the corpus-backed preflights run against.
 *
 * These scripts need a real, indexed account: the whole point of `memory`,
 * `capture`, `changes`, `dataset`, and `wrongclass` is that they exercise the
 * retrieval path over material a synthetic fixture cannot stand in for.
 *
 * The obvious way to say which account is to type the address into each file.
 * Six of them did, which put one person's email in the repository six times
 * over. That is a privacy leak and an attribution one, and it also meant nobody
 * else could run these without editing source.
 *
 * `PREFLIGHT_EMAIL` lives in `.env.local`, which is gitignored. Every one of
 * these scripts already loads it: they run through `tsx --env-file=.env.local`.
 */
export function preflightEmail(): string {
  const email = process.env.PREFLIGHT_EMAIL;
  if (!email) {
    console.error(
      "PREFLIGHT_EMAIL is not set.\n\n" +
        "  These preflights run against a real account holding an indexed corpus.\n" +
        "  Put the address in apps/web/.env.local:\n\n" +
        "    PREFLIGHT_EMAIL=you@example.com\n"
    );
    process.exit(1);
  }
  return email;
}
