/**
 * The origin Syla calls itself, under every deployment shape.
 *
 * This is a correctness test for an identity, not a formatting one. OAuth
 * clients pin the issuer and compare it, so the failure this guards against is
 * not an ugly URL: it is a deployment hostname becoming a second, parallel
 * authorization server that mints real tokens against real coursework and
 * outlives the deploy that created it.
 *
 * Offline and deterministic, so it runs in CI alongside the other evals rather
 * than needing a deployment to point at. The cases below are the four
 * environments this actually runs in.
 */
import { canonicalOrigin } from "../src/lib/origin";

let fail = 0;
const check = (what: string, actual: string, expected: string) => {
  const ok = actual === expected;
  if (!ok) fail++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `\n         got ${actual}\n         want ${expected}`}`);
};

/** A request as it would arrive at a given host. */
const at = (url: string) => new Request(url) as unknown as Parameters<typeof canonicalOrigin>[0];

/** Run one case with an exact environment, restoring whatever was there. */
function withEnv(
  env: { site?: string; vercel?: string },
  run: () => void
) {
  const prevSite = process.env.NEXT_PUBLIC_SITE_URL;
  const prevVercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  try {
    if (env.site === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = env.site;
    if (env.vercel === undefined) delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    else process.env.VERCEL_PROJECT_PRODUCTION_URL = env.vercel;
    run();
  } finally {
    if (prevSite === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = prevSite;
    if (prevVercel === undefined) delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    else process.env.VERCEL_PROJECT_PRODUCTION_URL = prevVercel;
  }
}

console.log("\nCanonical origin");

const ALIAS = "https://syla-e4p39r1pr-matthew-kims-projects-b1fc1628.vercel.app/api/mcp";

// The case the whole file exists for. Production is configured, and a request
// that arrived on a deployment hostname must still name the product.
withEnv({ site: "https://usesyla.app", vercel: "usesyla.app" }, () => {
  check("a deployment alias still reports the canonical origin", canonicalOrigin(at(ALIAS)), "https://usesyla.app");
  check(
    "and the canonical host is unchanged, so live connections survive",
    canonicalOrigin(at("https://usesyla.app/api/mcp")),
    "https://usesyla.app"
  );
});

// An unconfigured deployment. VERCEL_PROJECT_PRODUCTION_URL is the project's
// production domain, never the per-deployment alias, so it is still right.
withEnv({ vercel: "usesyla.app" }, () => {
  check(
    "an unset site url falls back to the project's production domain",
    canonicalOrigin(at(ALIAS)),
    "https://usesyla.app"
  );
});

// Local development. Neither variable is set, and pinning to production here
// would make the OAuth flow unresolvable on a developer's machine.
withEnv({}, () => {
  check(
    "local development resolves to the request",
    canonicalOrigin(at("http://localhost:3000/api/mcp")),
    "http://localhost:3000"
  );
  check(
    "including a non-default port",
    canonicalOrigin(at("http://localhost:3100/.well-known/oauth-protected-resource")),
    "http://localhost:3100"
  );
});

// A configured value with a path on it. Concatenated into an endpoint below it
// this produces URLs that resolve to nothing, so only the origin is kept.
withEnv({ site: "https://usesyla.app/app/" }, () => {
  check("a trailing path is discarded", canonicalOrigin(at(ALIAS)), "https://usesyla.app");
});

// A malformed value must not throw. This is read on the discovery path, and a
// metadata document that 500s surfaces only as a client saying it could not
// find Syla at all.
withEnv({ site: "not a url", vercel: "usesyla.app" }, () => {
  check(
    "a malformed site url falls through instead of throwing",
    canonicalOrigin(at(ALIAS)),
    "https://usesyla.app"
  );
});
withEnv({ site: "not a url" }, () => {
  check(
    "and falls all the way back to the request when nothing else is set",
    canonicalOrigin(at("http://localhost:3000/api/mcp")),
    "http://localhost:3000"
  );
});

console.log(fail ? `\n${fail} check(s) failed\n` : "\nAll checks passed\n");
process.exit(fail ? 1 : 0);
