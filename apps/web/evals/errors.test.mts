/**
 * What a failing route is allowed to say.
 *
 * The leak this guards against was not one bad line, it was nineteen of them
 * written over months by someone reasonably wanting failures to be
 * diagnosable. That instinct is right and it will recur, so the fix is not
 * "we removed the detail" but a check that notices the next time somebody adds
 * it back.
 *
 * Two halves, and the second is the one that keeps working after today:
 *
 *   1. `fail` and `refuse` behave: codes out, causes logged, ids correlated
 *   2. no route hands an exception message to a client
 *
 * The second is a lint over the source rather than a behavioural test, because
 * the failure mode is a route nobody thought to test at all.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fail, refuse } from "../src/lib/errors";

let failures = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

const here = dirname(fileURLToPath(import.meta.url));
const apiDir = join(here, "..", "src", "app", "api");

console.log("\nError responses");

// --- the helper -----------------------------------------------------------
{
  // Captured, because the whole point is that the cause goes somewhere.
  const logged: string[] = [];
  const realError = console.error;
  console.error = (line: unknown) => void logged.push(String(line));

  const secret = "duplicate key value violates unique constraint \"users_email_key\"";

  /*
   * Run it as production would.
   *
   * The detail is echoed back outside production on purpose, because a
   * developer reading their own terminal is not the threat and sending them to
   * find a log line is friction bought for nothing. That means the assertion
   * that matters here is about a NODE_ENV this file does not otherwise run
   * under, so it is set explicitly rather than assumed. Both halves are pinned
   * below: it must leak in development and must not in production, and getting
   * either backwards is a bug.
   */
  // Assigned rather than redefined: `process.env` is an exotic object that
  // rejects a property descriptor but accepts a plain write.
  const env = process.env as Record<string, string | undefined>;
  const realEnv = env.NODE_ENV;
  let response: Response;
  let devResponse: Response;
  try {
    devResponse = fail("could_not_delete", 500, new Error(secret), { userId: "u1" });
    env.NODE_ENV = "production";
    response = fail("could_not_delete", 500, new Error(secret), { userId: "u1" });
  } finally {
    if (realEnv === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = realEnv;
    console.error = realError;
  }

  const body = await response.json();
  const devBody = await devResponse.json();

  check("a failure returns its code", body.error === "could_not_delete", body.error);
  check("and a request id to quote", /^[0-9a-f]{8}$/.test(body.requestId ?? ""), body.requestId);
  check("and the declared status", response.status === 500, String(response.status));
  check(
    "in production the cause never reaches the client",
    !JSON.stringify(body).includes("users_email_key"),
    JSON.stringify(body)
  );
  check(
    "in development it does, so a developer is not sent hunting",
    JSON.stringify(devBody).includes("users_email_key")
  );
  check("either way it reaches the log", logged.some((l) => l.includes("users_email_key")));

  // The last one: two calls were made above, and the production response is the
  // second, so the first structured line belongs to the development call.
  const entry = JSON.parse(logged.filter((l) => l.startsWith("{")).at(-1) ?? "{}");
  check("the log line is structured, not prose", entry.code === "could_not_delete");
  check(
    "and carries the same id the client was given",
    entry.requestId === body.requestId,
    `${entry.requestId} vs ${body.requestId}`
  );
  check("with the user, for correlation", entry.userId === "u1");
}

// --- refusals are not failures --------------------------------------------
{
  const logged: string[] = [];
  const realError = console.error;
  console.error = (line: unknown) => void logged.push(String(line));

  let response: Response;
  try {
    response = refuse("rate_limited", 429, { publicFields: { retryAfterSeconds: 30 } });
  } finally {
    console.error = realError;
  }
  const body = await response.json();

  check("a refusal returns its code", body.error === "rate_limited");
  check("and the fact the client acts on", body.retryAfterSeconds === 30);
  // A channel that fires when the API is working correctly is a channel that
  // gets muted, and it gets muted before the day it matters.
  check("and reports nothing, because nothing went wrong", logged.length === 0, `${logged.length} lines`);
  check("and carries no request id, because there is nothing to correlate", !("requestId" in body));
}

// --- the source lint -------------------------------------------------------
{
  const routes: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name === "route.ts") routes.push(full);
    }
  };
  walk(apiDir);

  /**
   * A response body that interpolates an exception.
   *
   * Deliberately narrow. It looks for a `detail`, `message` or `error` field
   * built from something that is obviously a thrown value, which is exactly the
   * shape every one of the nineteen had, rather than trying to decide in
   * general whether a string is sensitive.
   */
  const LEAK = /(detail|message|reason)\s*:\s*(\(?\s*[a-zA-Z]*[eE]rror\s*(as Error)?\s*\)?\??\.message|\(e as Error\)\.message|String\(e\))/;

  /** Files allowed to do it, with the reason stated at the call site. */
  const ALLOWED = new Set(["artifacts/upload/route.ts"]);

  const offenders: string[] = [];
  for (const file of routes) {
    const rel = file.slice(apiDir.length + 1);
    if (ALLOWED.has(rel)) continue;
    const source = readFileSync(file, "utf8");
    for (const [i, line] of source.split("\n").entries()) {
      if (LEAK.test(line)) offenders.push(`${rel}:${i + 1}`);
    }
  }

  check(
    `no route hands an exception message to a client (${routes.length} scanned)`,
    offenders.length === 0,
    offenders.join(", ")
  );

  // The allowance is not a loophole: it is one file, and it has to keep saying
  // why. If the comment goes, the exemption should go with it.
  const upload = readFileSync(join(apiDir, "artifacts/upload/route.ts"), "utf8");
  check(
    "and the one exemption still explains itself",
    upload.includes("describes the student's own"),
    "the justification comment is gone; re-justify or remove the exemption"
  );
}

console.log(failures ? `\n${failures} check(s) failed\n` : "\nAll checks passed\n");
process.exit(failures ? 1 : 0);
