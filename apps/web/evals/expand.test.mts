/**
 * What a model's rewrite list must survive.
 *
 * expandQuery trusts a small model to return two rewrites; this holds the
 * sanitizer to its contract offline, because the failure mode of a sloppy
 * parse is not an error, it is a junk string quietly becoming a vector search.
 *
 *   pnpm --filter web eval:expand
 */
import { EXPANSION_TRIGGER, sanitizeRewrites } from "../src/lib/expand.ts";

let failures = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

console.log("\nWhat survives");
{
  const out = sanitizeRewrites(["substitution and income effects", "price change decomposition"], "the SE and IE thing");
  check("two honest rewrites pass through", out.length === 2);
  check("order is preserved", out[0] === "substitution and income effects");
  check("whitespace is trimmed", sanitizeRewrites(["  ridge regression  "], "q")[0] === "ridge regression");
}

console.log("\nWhat dies");
{
  check("a non-array is empty, not a throw", sanitizeRewrites("ridge", "q").length === 0);
  check("null is empty", sanitizeRewrites(null, "q").length === 0);
  check("non-strings are dropped", sanitizeRewrites([1, {}, "real"], "q").length === 1);
  check("empty strings are dropped", sanitizeRewrites(["", "  ", "real"], "q").length === 1);
  check("a 200+ char runaway is dropped", sanitizeRewrites(["x".repeat(201)], "q").length === 0);
  check(
    "an echo of the question is dropped, case-insensitively",
    sanitizeRewrites(["What Is Ridge Regression"], "what is ridge regression").length === 0
  );
  check("a third rewrite is cut, whatever the model felt like", sanitizeRewrites(["a", "b", "c"], "q").length === 2);
}

console.log("\nThe trigger");
{
  // The swept value. Moving it is a product decision that re-runs the sweep,
  // not a drive-by; this check makes the drive-by fail loudly.
  check("trigger sits at the measured knee", EXPANSION_TRIGGER === 0.55, `got ${EXPANSION_TRIGGER}`);
  check("trigger is above the relevance floor", EXPANSION_TRIGGER > 0.2);
}

console.log(failures ? `\n${failures} check(s) failed\n` : "\nAll checks passed\n");
process.exit(failures ? 1 : 0);
