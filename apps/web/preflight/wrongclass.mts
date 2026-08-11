/**
 * Answering from the wrong class, and knowing it.
 *
 * Scoping material search to the panel is correct: "explain question 3" means
 * the class the student said they were working in. The failure it creates is
 * quieter than the one it fixes. With the statistics class selected, an
 * economics question gets the nearest thing statistics holds, which on this
 * corpus is a linear regression textbook quoted at someone asking about the
 * substitution effect. That reads as Syla being confidently wrong, not as a
 * scope they set an hour ago.
 *
 * Most of these checks are about restraint. A hint that fires whenever a scoped
 * search is imperfect would tell a student they are in the wrong class every
 * time their own course answers a bit weakly, which is worse than silence.
 *
 * ── Which account this runs against ─────────────────────────────────────────
 *
 * Three environment variables, because the alternative is committing one
 * person's email address and timetable to the repository. Set them in
 * `.env.local`, which is gitignored:
 *
 *   PREFLIGHT_EMAIL           the account holding the indexed corpus
 *   PREFLIGHT_COURSE_QUIET    a course that cannot answer an economics question
 *   PREFLIGHT_COURSE_ANSWERS  the course that can
 */
import { createAdminClient } from "../src/lib/supabase/admin";
import { TOOLS } from "../src/lib/mcp/tools";
import { preflightEmail } from "./account.mts";

let fail = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) fail++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

const EMAIL = preflightEmail();
const QUIET_COURSE = process.env.PREFLIGHT_COURSE_QUIET ?? "STAT 226";
const ANSWERING_COURSE = process.env.PREFLIGHT_COURSE_ANSWERS ?? "ECON 101";

const admin = createAdminClient();
const { data: user } = await admin
  .from("users")
  .select("id, active_course_id")
  .eq("email", EMAIL)
  .single();
if (!user) {
  console.error(`no user with email ${EMAIL}`);
  process.exit(1);
}
const userId = user.id as string;
const original = (user.active_course_id as string | null) ?? null;

const { data: courses } = await admin
  .from("courses")
  .select("id, code")
  .eq("user_id", userId);

const find = (needle: string) =>
  (courses ?? []).find((c) => (c.code as string).includes(needle));
const quiet = find(QUIET_COURSE);
const answering = find(ANSWERING_COURSE);
if (!quiet || !answering) {
  console.error(
    `this account has no course matching "${QUIET_COURSE}" and "${ANSWERING_COURSE}"; ` +
      "set PREFLIGHT_COURSE_QUIET and PREFLIGHT_COURSE_ANSWERS to codes it does have"
  );
  process.exit(1);
}

const search = TOOLS.find((t) => t.name === "search_course_materials")!;
const setActive = (id: string | null) =>
  admin.from("users").update({ active_course_id: id }).eq("id", userId);

type Result = { scope: string; wrongCourse?: string; passages: unknown[] };

try {
  // --- 1. the case that started this ---------------------------------------
  // The quiet course holds three artifacts, two of them large textbooks. It has no
  // answer to an economics question and should say so.
  await setActive(quiet.id as string);
  const wrong = (await search.handler({ query: "substitution effect" }, { userId, tier: "pro" })) as Result;
  check("a scoped search that finds nothing good says where the material is", !!wrong.wrongCourse, wrong.wrongCourse ? "" : "silent");
  check("and names the course that actually has it", !!wrong.wrongCourse?.includes(ANSWERING_COURSE.split(" ")[0]), wrong.wrongCourse?.slice(0, 80) ?? "");
  check("without silently widening the scope", wrong.scope.includes(QUIET_COURSE), wrong.scope);

  // --- 2. restraint: a class that does answer gets no hint ------------------
  const right = (await search.handler({ query: "linear regression" }, { userId, tier: "pro" })) as Result;
  check("a class that can answer gets no hint", !right.wrongCourse, right.wrongCourse?.slice(0, 60) ?? "");

  await setActive(answering.id as string);
  const econOk = (await search.handler({ query: "substitution effect" }, { userId, tier: "pro" })) as Result;
  check("nor does the right class for the same question", !econOk.wrongCourse, econOk.wrongCourse?.slice(0, 60) ?? "");

  // --- 3. restraint: nobody has the answer, so nobody is the wrong class ----
  const nowhere = (await search.handler({ query: "how to bake sourdough bread" }, { userId, tier: "pro" })) as Result;
  check("a question no course covers produces no hint", !nowhere.wrongCourse, nowhere.wrongCourse?.slice(0, 60) ?? "");

  // --- 4. an explicitly named course is an instruction, not a preference ----
  // The student naming the quiet course in the question means they meant it. Second
  // guessing that is different from reminding them about a stale panel.
  const named = (await search.handler(
    { query: "substitution effect", course: QUIET_COURSE },
    { userId, tier: "pro" }
  )) as Result;
  check("naming a course in the question suppresses the hint", !named.wrongCourse, named.wrongCourse?.slice(0, 60) ?? "");
  check("and still scopes to it", named.scope.includes(QUIET_COURSE), named.scope);
} finally {
  await setActive(original);
}

console.log(fail ? `\n  ${fail} failed` : "\n  all passed");
process.exit(fail ? 1 : 0);
