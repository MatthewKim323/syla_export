/**
 * Learning memory tests.
 *
 * The feature's whole claim is that it can tell a study session from a sticking
 * point, so most of these assert that distinction directly. The last group is
 * different in kind: it asserts that nothing this module emits describes the
 * student rather than their questions. That is a product constraint, not a
 * correctness one, and it is exactly the sort of thing that erodes silently
 * once someone writes a friendlier-sounding sentence.
 */
import { summarizeStudy, type StudySignal } from "@syla/core";

const NOW = Date.parse("2026-04-20T12:00:00Z");
const at = (daysAgo: number, hour = 9) =>
  new Date(NOW - daysAgo * 86_400_000 - (12 - hour) * 3_600_000).toISOString();

let fail = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

/** Unit vectors on separate axes: same axis clusters, different axes cannot. */
const axis = (i: number, jitter = 0): number[] => {
  const v: number[] = Array.from({ length: 8 }, (_, k) => (k === i ? 1 : 0));
  if (jitter) v[(i + 1) % 8] = jitter;
  const norm = Math.hypot(...v);
  return v.map((x) => x / norm);
};

const sig = (o: Partial<StudySignal> = {}): StudySignal => ({
  courseId: "econ",
  courseCode: "ECON 10A",
  query: "explain elasticity",
  embedding: axis(0),
  resultCount: 5,
  topScore: 0.62,
  occurredAt: at(1),
  ...o,
});

// --- 1. one sitting is not a sticking point ---------------------------------
const oneSitting = summarizeStudy(
  [
    sig({ query: "what is elasticity", occurredAt: at(2, 9) }),
    sig({ query: "how do you calculate elasticity", occurredAt: at(2, 10), embedding: axis(0, 0.1) }),
    sig({ query: "elasticity of demand formula", occurredAt: at(2, 11), embedding: axis(0, 0.15) }),
  ],
  NOW
);
check("three questions in one sitting is not a focus", oneSitting.focuses.length === 0, `${oneSitting.focuses.length} focuses`);
check("but they still count as attention", oneSitting.totalQuestions === 3);
check("and the headline says so honestly", !!oneSitting.headline?.includes("no repeated topic"), oneSitting.headline ?? "null");

// --- 2. coming back on separate days is ------------------------------------
const cameBack = summarizeStudy(
  [
    sig({ query: "what is elasticity", occurredAt: at(6) }),
    sig({ query: "how do you calculate elasticity", occurredAt: at(4), embedding: axis(0, 0.1) }),
    sig({ query: "elasticity of demand formula", occurredAt: at(1), embedding: axis(0, 0.15) }),
  ],
  NOW
);
check("the same three across three days is a focus", cameBack.focuses.length === 1);
check("and it reports days, not questions, as the signal", cameBack.focuses[0]?.occasions === 3, `${cameBack.focuses[0]?.occasions}`);

// --- 3. same words, different class, different question ---------------------
const twoCourses = summarizeStudy(
  [
    sig({ query: "what is on the midterm", courseId: "econ", courseCode: "ECON 10A", occurredAt: at(5) }),
    sig({ query: "what is on the midterm", courseId: "econ", courseCode: "ECON 10A", occurredAt: at(3) }),
    sig({ query: "what is on the midterm", courseId: "pstat", courseCode: "PSTAT 100", occurredAt: at(5) }),
    sig({ query: "what is on the midterm", courseId: "pstat", courseCode: "PSTAT 100", occurredAt: at(3) }),
  ],
  NOW
);
check("identical wording in two classes stays two focuses", twoCourses.focuses.length === 2, `${twoCourses.focuses.length}`);

// --- 4. attention decays ----------------------------------------------------
const decayed = summarizeStudy(
  [
    // Older topic, asked more.
    sig({ query: "opportunity cost", embedding: axis(1), occurredAt: at(40) }),
    sig({ query: "opportunity cost tradeoff", embedding: axis(1, 0.1), occurredAt: at(38) }),
    sig({ query: "define opportunity cost", embedding: axis(1, 0.05), occurredAt: at(36) }),
    // Recent topic, asked less.
    sig({ query: "deadweight loss", embedding: axis(2), occurredAt: at(3) }),
    sig({ query: "deadweight loss triangle", embedding: axis(2, 0.1), occurredAt: at(1) }),
  ],
  NOW
);
check("a recent topic outranks an older one asked more often", decayed.focuses[0]?.label.includes("deadweight"), decayed.focuses[0]?.label);

const stale = summarizeStudy(
  [
    sig({ query: "old thing", occurredAt: at(80) }),
    sig({ query: "old thing again", occurredAt: at(75), embedding: axis(0, 0.1) }),
  ],
  NOW
);
check("signals past the window drop out entirely", stale.totalQuestions === 0 && stale.headline === null);

// --- 5. gaps are the useful half -------------------------------------------
const gap = summarizeStudy(
  [
    sig({ query: "lagrange multipliers", embedding: axis(3), resultCount: 0, topScore: null, occurredAt: at(5) }),
    sig({ query: "how to use lagrange multipliers", embedding: axis(3, 0.1), resultCount: 1, topScore: 0.21, occurredAt: at(2) }),
  ],
  NOW
);
check("questions the corpus did not answer become a gap", gap.gaps.length === 1);
check("the gap says the materials are missing it", !!gap.gaps[0]?.summary.includes("did not cover"), gap.gaps[0]?.summary);
check("and a gap leads the headline over a plain focus", !!gap.headline?.includes("without a good answer"), gap.headline ?? "null");

const answeredWell = summarizeStudy(
  [
    sig({ query: "elasticity", occurredAt: at(5), topScore: 0.61 }),
    sig({ query: "elasticity again", occurredAt: at(2), topScore: 0.58, embedding: axis(0, 0.1) }),
  ],
  NOW
);
check("a well-answered recurring topic is not a gap", answeredWell.gaps.length === 0 && answeredWell.focuses.length === 1);

// --- 6. the label is the clearest phrasing, not the first -------------------
// Two tight paraphrases plus one loose one: the centre should be a tight one.
const labelled = summarizeStudy(
  [
    sig({ query: "loose outlier phrasing", embedding: axis(0, 0.45), occurredAt: at(6) }),
    sig({ query: "how do you compute price elasticity", embedding: axis(0), occurredAt: at(4) }),
    sig({ query: "how do you compute elasticity of demand", embedding: axis(0, 0.05), occurredAt: at(2) }),
  ],
  NOW
);
check("the label is the most central phrasing, not the first asked", labelled.focuses[0]?.label !== "loose outlier phrasing", labelled.focuses[0]?.label);
check("other phrasings are kept as variants", (labelled.focuses[0]?.variants.length ?? 0) >= 1);

// --- 7. a missing embedding degrades, never breaks --------------------------
const noVec = summarizeStudy(
  [
    sig({ query: "a", embedding: null, occurredAt: at(5) }),
    sig({ query: "b", embedding: null, occurredAt: at(3) }),
    sig({ query: "c", embedding: null, occurredAt: at(1) }),
  ],
  NOW
);
check("signals with no embedding still count as attention", noVec.totalQuestions === 3 && noVec.activeDays === 3);
check("but never invent a focus", noVec.focuses.length === 0);

// --- 8. course attention ----------------------------------------------------
const attention = summarizeStudy(
  [
    sig({ courseCode: "ECON 10A", occurredAt: at(5) }),
    sig({ courseCode: "ECON 10A", occurredAt: at(4) }),
    sig({ courseCode: "ECON 10A", occurredAt: at(3) }),
    sig({ courseCode: "PSTAT 100", courseId: "pstat", occurredAt: at(2) }),
  ],
  NOW
);
check("course attention is ordered by volume", attention.byCourse[0]?.courseCode === "ECON 10A");
check("and reported as a share", Math.abs((attention.byCourse[0]?.share ?? 0) - 0.75) < 0.001, `${attention.byCourse[0]?.share}`);

// --- 9. it describes questions, never the student ---------------------------
// The one constraint that is about product ethics rather than correctness: Syla
// cannot see whether anyone understood anything, so it must never say so.
const VERDICTS = [
  "struggl", "weak", "poor", "fail", "confus", "doesn't understand",
  "does not understand", "bad at", "difficulty with", "trouble understanding",
  "mastery", "proficien",
];
const everything = [
  ...gap.focuses.map((f) => f.summary),
  ...gap.gaps.map((f) => f.summary),
  ...cameBack.focuses.map((f) => f.summary),
  gap.headline ?? "",
  cameBack.headline ?? "",
  oneSitting.headline ?? "",
].join(" ").toLowerCase();
const leaked = VERDICTS.filter((w) => everything.includes(w));
check("nothing emitted claims anything about the student's understanding", leaked.length === 0, leaked.join(", "));

console.log(fail ? `\n${fail} failed` : "\nall passed");
process.exit(fail ? 1 : 0);
