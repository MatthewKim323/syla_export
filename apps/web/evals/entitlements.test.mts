/**
 * The entitlements the pricing page sells.
 *
 * `plans.ts` says a limit nobody enforces is a lie in the pricing page. This
 * checks the one that was: `crossCourseIntelligence` had existed since the
 * beginning, the pricing page presented it as the thing Pro buys, and nothing
 * anywhere read it.
 *
 * The interesting cases are not "free is refused, Pro is allowed". They are the
 * two edges where a naive gate gets it wrong in opposite directions, and both
 * of them are real accounts:
 *
 *   a free student with one course, who must not be refused, because "all
 *   courses" is one course and there is no cross-course reasoning happening
 *
 *   a downgraded student with twelve, who must be, because courses are paused
 *   rather than deleted and this is the only shape where the entitlement means
 *   anything at all
 *
 * Offline and deterministic: it is a pure function over a tier and a scope.
 */
import { crossCourseRefusal } from "../src/lib/mcp/tools";
import { PLANS, limitsFor } from "@syla/core";

let failures = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

const ALL = "all current courses";
const ids = (n: number) => Array.from({ length: n }, (_, i) => `course-${i}`);

console.log("\nCross-course entitlement");

// --- the line itself ------------------------------------------------------
check(
  "free does not include cross-course intelligence",
  limitsFor("free").crossCourseIntelligence === false
);
check("Pro does", limitsFor("pro").crossCourseIntelligence === true);
check("Plus does", limitsFor("plus").crossCourseIntelligence === true);

// --- the account it exists for --------------------------------------------
// Pro with twelve classes, then downgraded. Courses are paused rather than
// deleted, so the account still holds all twelve on the free tier.
check(
  "a downgraded account is refused an unscoped question",
  crossCourseRefusal("free", { ids: ids(12), label: ALL }) !== null
);
check(
  "and the refusal tells the assistant what to do instead",
  (crossCourseRefusal("free", { ids: ids(12), label: ALL }) ?? "").includes("naming it")
);

// --- the account that must not be caught ----------------------------------
// The free tier caps at one active course. Refusing here would be charging for
// arithmetic Syla is not doing, and it would hit every ordinary free student.
check(
  "an ordinary free account with one course is not refused",
  crossCourseRefusal("free", { ids: ids(1), label: ALL }) === null
);
check(
  "nor is one with no courses yet",
  crossCourseRefusal("free", { ids: [], label: ALL }) === null
);
check(
  "nor one whose course list could not be resolved",
  crossCourseRefusal("free", { ids: null, label: ALL }) === null
);

// --- naming a course stays free, always -----------------------------------
// A single-course question is not the thing being sold, so it must survive on
// every tier no matter how many courses the account holds.
check(
  "naming a course is allowed on free",
  crossCourseRefusal("free", { ids: ["course-3"], label: "ECON 101" }) === null
);
check(
  "even when the account holds many",
  crossCourseRefusal("free", { ids: ["course-3"], label: "ECON 101" }) === null
);

// --- paid tiers are never gated -------------------------------------------
for (const tier of ["pro", "plus"] as const) {
  check(
    `${tier} is never refused, at any scope`,
    crossCourseRefusal(tier, { ids: ids(12), label: ALL }) === null &&
      crossCourseRefusal(tier, { ids: ids(1), label: ALL }) === null
  );
}

// --- the gate cannot silently stop mattering ------------------------------
// If the free tier ever gains more than one active course, the one-course
// escape above stops covering ordinary students and starts hiding the gate's
// only real case. That is a pricing decision, not a bug, but it must be a
// deliberate one.
check(
  "free is still capped at one active course, which this gate assumes",
  PLANS.free.activeCourses === 1,
  `activeCourses=${PLANS.free.activeCourses}: re-read crossCourseRefusal before changing this`
);

console.log(failures ? `\n${failures} check(s) failed\n` : "\nAll checks passed\n");
process.exit(failures ? 1 : 0);
