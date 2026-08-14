/**
 * Router cases.
 *
 * The eval harness covers routing too, but only for the 35 judged questions.
 * These are the phrasings around the boundary, which is where every router bug
 * so far has lived: "what is due this week" opens exactly like "what is price
 * elasticity", and one shared regex sent both to the same place.
 *
 * Cheap and offline, so run them before the full eval.
 */
import { classifyQuery } from "@syla/core";
const CASES: [string, string][] = [
  // deadlines and status: must never touch the material index
  ["what is due this week", "structured"],
  ["what is due tomorrow", "structured"],
  ["what are the deadlines", "structured"],
  ["what is left to submit", "structured"],
  ["what is coming up next week", "structured"],
  ["when is my next assignment due", "structured"],
  ["what did I get on problem set 4", "structured"],
  ["what is my current grade", "structured"],
  ["did I submit assignment 2", "structured"],
  // The adverb variants. "have I already submitted" routed to material until
  // the retrieval eval's structured slice caught it.
  ["which assignments have I already submitted", "structured"],
  ["have I ever turned in the lab report", "structured"],
  ["did I not hand in problem set 3", "structured"],
  ["am I passing econ 101", "structured"],
  // definitions: must reach the material index
  ["what is price elasticity of demand", "material"],
  ["what is a Giffen good", "material"],
  ["what are isoquants", "material"],
  ["explain the substitution effect", "material"],
  ["define marginal rate of substitution", "material"],
  ["how does present value work", "material"],
  ["why is the demand curve downward sloping", "material"],
  ["walk me through cost minimization", "material"],
  ["which lecture covers regularization", "material"],
  ["give me an example of a budget constraint", "material"],
  // grade composition: policy, not a recorded value
  ["how is my grade calculated", "material"],
  ["what percent of my grade is the final worth", "material"],
  ["what is the grading breakdown", "material"],
  // exam prep
  ["what should I study for my final", "material"],
  ["what topics are on the midterm", "material"],
  // genuinely both
  ["what is due this week and explain what it covers", "mixed"],
];
let fail = 0;
for (const [q, want] of CASES) {
  const got = classifyQuery(q).intent;
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${want.padEnd(10)} got=${got.padEnd(10)} "${q}"`);
}
console.log(fail ? `\n${fail} FAILED of ${CASES.length}` : `\nall ${CASES.length} passed`);
process.exit(fail ? 1 : 0);
