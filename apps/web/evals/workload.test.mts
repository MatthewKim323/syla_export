/**
 * Cross-course workload tests.
 *
 * The whole feature is a judgement about which week hurts, so these assert
 * relative ordering and the three design decisions that make it non-obvious:
 * weight is per-course, severity is relative to the student, and a single
 * course stacking its own work is not news.
 */
import { analyzeWorkload, weighItems, findCollisions, type WorkloadItem } from "@syla/core";

const NOW = new Date("2026-04-20T00:00:00Z");
const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000).toISOString();

let fail = 0;
const check = (what: string, ok: boolean, detail = "") => { if (!ok) fail++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`); };

let n = 0;
const item = (o: Partial<WorkloadItem> = {}): WorkloadItem => ({
  id: `i${n++}`, courseId: "pstat", courseCode: "PSTAT 100", title: "Lab",
  dueAt: at(3), pointsPossible: 20, submitted: false, ...o,
});

// --- 1. weight is share of the course, not raw points -----------------------
// Real shape: PSTAT totals 540 over many items, ECON totals 40 over two.
const mixed = weighItems([
  ...Array.from({ length: 12 }, (_, i) => item({ id: `p${i}`, pointsPossible: i === 2 ? 100 : 20 })),
  item({ id: "e1", courseId: "econ", courseCode: "ECON 10A", title: "Midterm 1", pointsPossible: 20 }),
  item({ id: "e2", courseId: "econ", courseCode: "ECON 10A", title: "Midterm 2", pointsPossible: 20 }),
]);
const econMid = mixed.find((i) => i.id === "e1")!;
const pstatLab = mixed.find((i) => i.id === "p0")!;
check("a 20-point ECON midterm outweighs a 20-point PSTAT lab", econMid.weight > pstatLab.weight, `${econMid.weight.toFixed(3)} vs ${pstatLab.weight.toFixed(3)}`);
check("the ECON midterm is half its course", Math.abs(econMid.weight - 0.5) < 0.01, econMid.weight.toFixed(3));

// --- zero-point and unpointed work still counts -----------------------------
const withZero = weighItems([
  item({ id: "z", title: "Project Outline", pointsPossible: 0 }),
  item({ id: "a", pointsPossible: 20 }),
  item({ id: "b", pointsPossible: 20 }),
]);
check("a zero-point item is not invisible", withZero.find((i) => i.id === "z")!.weight > 0, String(withZero.find((i) => i.id === "z")!.weight));
const noPoints = weighItems([item({ id: "n1", pointsPossible: null }), item({ id: "n2", pointsPossible: null })]);
check("a course with no points at all splits evenly", Math.abs(noPoints[0].weight - 0.5) < 1e-9, String(noPoints[0].weight));

// --- 2. cross-course collisions, not single-course clustering ---------------
const oneCourse = findCollisions(weighItems([
  item({ id: "a", dueAt: at(2) }), item({ id: "b", dueAt: at(3) }), item({ id: "c", dueAt: at(4) }),
]), NOW, 0.1);
check("three deadlines in one course is not a collision", oneCourse.length === 0, `${oneCourse.length} found`);

const twoCourses = findCollisions(weighItems([
  item({ id: "a", dueAt: at(2) }),
  item({ id: "b", courseId: "econ", courseCode: "ECON 10A", title: "Midterm 1", dueAt: at(3), pointsPossible: 20 }),
]), NOW, 0.1);
check("two deadlines across two courses is a collision", twoCourses.length === 1, `${twoCourses.length} found`);
check("and it names both courses", twoCourses[0]?.courses.length === 2, JSON.stringify(twoCourses[0]?.courses));
check("with a readable headline", /2 deadlines across 2 courses/.test(twoCourses[0]?.headline ?? ""), twoCourses[0]?.headline ?? "");
check("and never claims more than 100% of a course's grade", !/\d{3,}%/.test(twoCourses[0]?.headline ?? ""), twoCourses[0]?.headline ?? "");

// --- deadlines far apart do not collide -------------------------------------
const apart = findCollisions(weighItems([
  item({ id: "a", dueAt: at(2) }),
  item({ id: "b", courseId: "econ", courseCode: "ECON", dueAt: at(20) }),
]), NOW, 0.1);
check("deadlines weeks apart do not collide", apart.length === 0);

// --- a weekend spanning two calendar weeks is still caught ------------------
const weekend = findCollisions(weighItems([
  item({ id: "fri", dueAt: "2026-04-24T23:00:00Z" }),
  item({ id: "mon", courseId: "econ", courseCode: "ECON", dueAt: "2026-04-27T09:00:00Z" }),
]), NOW, 0.1);
check("a Friday and the following Monday collide despite different weeks", weekend.length === 1, `${weekend.length}`);

// --- 3. severity is relative to the student ---------------------------------
// Load is "how much of a course's grade lands here", so a student whose whole
// grade rests on two assessments genuinely has heavier weeks than one with the
// same work split across thirty. That is the metric behaving correctly, and an
// earlier version of this test asserted the opposite.
const spread = analyzeWorkload(
  Array.from({ length: 30 }, (_, i) => item({ id: `s${i}`, dueAt: at(i - 10), pointsPossible: 20 })), NOW);
const concentrated = analyzeWorkload([
  item({ id: "c1", dueAt: at(2), pointsPossible: 50 }),
  item({ id: "c2", dueAt: at(3), pointsPossible: 50 }),
], NOW);
check("concentrated assessment produces a heavier baseline than spread work",
  concentrated.baselineLoad > spread.baselineLoad, `${concentrated.baselineLoad} vs ${spread.baselineLoad}`);

// Severity is the ratio to that baseline, so an identical pile-up reads
// differently depending on whose semester it lands in.
const steady = Array.from({ length: 16 }, (_, i) => item({ id: `t${i}`, dueAt: at(i * 3 - 20), pointsPossible: 20 }));
const forSteady = analyzeWorkload([
  ...steady,
  item({ id: "x1", dueAt: at(2), pointsPossible: 20 }),
  item({ id: "x2", courseId: "econ", courseCode: "ECON", dueAt: at(3), pointsPossible: 20 }),
], NOW);
check("a pile-up on a steady semester is graded against that semester",
  forSteady.collisions.length === 1 && forSteady.collisions[0].severity !== undefined,
  forSteady.collisions[0]?.severity ?? "none");
check("baseline is the median weekly load, not a constant", forSteady.baselineLoad > 0, String(forSteady.baselineLoad));

// --- submitted work is excluded ---------------------------------------------
const done = analyzeWorkload([
  item({ id: "s1", dueAt: at(2), submitted: true }),
  item({ id: "s2", courseId: "econ", courseCode: "ECON", dueAt: at(3), submitted: true }),
], NOW);
check("submitted work raises no collision", done.collisions.length === 0);
check("and counts as no open items", done.openItems === 0);

// --- past deadlines are not upcoming ----------------------------------------
const past = analyzeWorkload([item({ id: "p", dueAt: at(-5) }), item({ id: "q", dueAt: at(-3), courseId: "econ" })], NOW);
check("past deadlines do not collide", past.collisions.length === 0);

// --- quiet windows ----------------------------------------------------------
const quiet = analyzeWorkload([item({ id: "far", dueAt: at(20) })], NOW);
check("a long gap is reported as a quiet window", quiet.quietWindows.length > 0, JSON.stringify(quiet.quietWindows.map((w) => w.days)));
check("and its length is right", quiet.quietWindows[0].days >= 19, String(quiet.quietWindows[0].days));

// --- headline ---------------------------------------------------------------
const realistic = analyzeWorkload([
  item({ id: "r1", title: "Assignment 1", dueAt: at(1), pointsPossible: 100 }),
  item({ id: "r2", courseId: "econ", courseCode: "ECON 10A", title: "Midterm 1", dueAt: at(3), pointsPossible: 20 }),
  item({ id: "r3", title: "Lab 5", dueAt: at(12) }),
], NOW);
check("the headline leads with the collision", /deadlines across 2 courses/.test(realistic.headline ?? ""), realistic.headline ?? "");
check("next deadline is the soonest open item", realistic.nextDeadline?.title === "Assignment 1", realistic.nextDeadline?.title ?? "");

const calm = analyzeWorkload([item({ id: "c1", title: "Lab 9", dueAt: at(6) })], NOW);
check("with no collision it names what is next", /Lab 9/.test(calm.headline ?? ""), calm.headline ?? "");

// --- degenerate -------------------------------------------------------------
const empty = analyzeWorkload([], NOW);
check("no work yields no headline", empty.headline === null && empty.collisions.length === 0);

// A finished term is the common case for a corpus synced after the semester
// ended, and "45 clear days" is not a planning opportunity there.
const finished = analyzeWorkload([
  item({ id: "old1", dueAt: at(-40), submitted: true }),
  item({ id: "old2", courseId: "econ", courseCode: "ECON", dueAt: at(-30), submitted: true }),
], NOW);
check("a finished term reports no headline", finished.headline === null);
check("and offers no quiet window", finished.quietWindows.length === 0, String(finished.quietWindows.length));
check("and no open items", finished.openItems === 0);
check("weights stay within [0,1]", mixed.every((i) => i.weight >= 0 && i.weight <= 1));

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
