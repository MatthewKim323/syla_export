/**
 * Where `?next=` may send somebody.
 *
 * The param exists so sign-in can resume an interrupted journey, and it is
 * attacker-writable by construction: it arrives in the URL of a page people
 * are told to trust. Every value below either stays on this site or dies.
 *
 *   pnpm --filter web eval:redirects
 */
import { safeNextPath } from "../src/lib/safe-next";

let failures = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

console.log("\nDestinations that survive");
{
  check("a plain path", safeNextPath("/home") === "/home");
  check("a nested path", safeNextPath("/courses/abc-123") === "/courses/abc-123");
  check(
    "a path with a query, which the extension authorize flow needs",
    safeNextPath("/authorize?state=xyz") === "/authorize?state=xyz"
  );
  check(
    "the OAuth consent detour, query intact",
    safeNextPath("/oauth/consent?client_id=a&redirect_uri=b") ===
      "/oauth/consent?client_id=a&redirect_uri=b"
  );
}

console.log("\nDestinations that die");
{
  check("an absolute URL", safeNextPath("https://evil.example") === null);
  check("a protocol-relative URL", safeNextPath("//evil.example") === null);
  check("the backslash spelling of the same", safeNextPath("/\\evil.example") === null);
  check("a javascript: URL", safeNextPath("javascript:alert(1)") === null);
  check("a scheme with no slashes", safeNextPath("mailto:a@evil.example") === null);
  check("a relative path, which resolves unpredictably", safeNextPath("home") === null);
  check("an empty string", safeNextPath("") === null);
  check("null", safeNextPath(null) === null);
  check("undefined", safeNextPath(undefined) === null);
  check("a newline smuggled into the path", safeNextPath("/home\nSet-Cookie: x") === null);
  check("a tab", safeNextPath("/\thome") === null);
  check("a null byte", safeNextPath("/home\x00") === null);
}

console.log(failures ? `\n${failures} check(s) failed\n` : "\nAll checks passed\n");
process.exit(failures ? 1 : 0);
