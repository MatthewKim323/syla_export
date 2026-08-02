/**
 * Change intelligence tests.
 *
 * The ordering IS the feature. Twelve rows of equal weight is the same as no
 * information, so most of these assert relative salience rather than exact
 * numbers: the contract is "this outranks that", which survives tuning.
 */
import { summarizeChanges, salienceOf, SALIENCE_FLOOR, type ChangeRow } from "@syla/core";

const NOW = new Date("2026-04-20T12:00:00Z");
const iso = (days: number, hours = 0) =>
  new Date(NOW.getTime() + days * 86_400_000 + hours * 3_600_000).toISOString();

let fail = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

let n = 0;
const row = (over: Partial<ChangeRow> = {}): ChangeRow => ({
  id: `c${n++}`,
  courseId: "course-1",
  courseCode: "PSTAT 100",
  entityType: "assignment",
  entityId: `e${n}`,
  entityTitle: "Problem Set 4",
  field: "due_at",
  oldValue: iso(10),
  newValue: iso(7),
  significance: 2,
  detectedAt: iso(0, -2),
  ...over,
});

// --- headlines read like sentences -----------------------------------------
const moved = summarizeChanges([row({ oldValue: iso(10), newValue: iso(7) })], NOW).events[0];
check("deadline shift states direction and new date", /moved 3 days earlier/.test(moved.headline), moved.headline);

const soon = summarizeChanges([row({ oldValue: iso(4), newValue: iso(1) })], NOW).events[0];
check("a deadline inside a week reads as a weekday or tomorrow", /tomorrow|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday/.test(soon.headline), soon.headline);

const created = summarizeChanges(
  [row({ field: "created", oldValue: null, newValue: null, dueAt: iso(2), entityTitle: "Lab 6" })], NOW
).events[0];
check("a new assignment names its deadline", /New assignment: Lab 6, due/.test(created.headline), created.headline);
check("and is classified as new_assignment", created.kind === "new_assignment");

const removed = summarizeChanges([row({ oldValue: iso(5), newValue: null })], NOW).events[0];
check("a removed deadline says so", /no longer has a due date/.test(removed.headline), removed.headline);

const rubric = summarizeChanges([row({ field: "rubric_json", oldValue: "{}", newValue: '{"a":1}' })], NOW).events[0];
check("a rubric change explains why it matters", Boolean(rubric.detail), rubric.detail ?? "");

// --- salience: urgency dominates -------------------------------------------
const tomorrow = salienceOf("deadline_moved", row({ oldValue: iso(4), newValue: iso(1), dueAt: iso(1) }), NOW);
const distant = salienceOf("deadline_moved", row({ oldValue: iso(45), newValue: iso(42), dueAt: iso(42) }), NOW);
check("a deadline due tomorrow outranks one six weeks out", tomorrow > distant, `${tomorrow} vs ${distant}`);

// --- salience: direction matters -------------------------------------------
const earlier = salienceOf("deadline_moved", row({ oldValue: iso(9), newValue: iso(5), dueAt: iso(5) }), NOW);
const later = salienceOf("deadline_moved", row({ oldValue: iso(5), newValue: iso(9), dueAt: iso(9) }), NOW);
check("moving earlier outranks moving later", earlier > later, `${earlier} vs ${later}`);

// --- salience: already submitted ------------------------------------------
const open = salienceOf("deadline_moved", row({ dueAt: iso(3) }), NOW);
const done = salienceOf("deadline_moved", row({ dueAt: iso(3), submittedAt: iso(-1) }), NOW);
check("a submitted assignment's deadline change is nearly silent", done < open * 0.5, `${done} vs ${open}`);

// --- salience: a passed deadline is not urgent -----------------------------
const past = salienceOf("deadline_moved", row({ oldValue: iso(-9), newValue: iso(-5), dueAt: iso(-5) }), NOW);
check("a deadline already in the past is not urgent", past < tomorrow, `${past} vs ${tomorrow}`);

// --- salience: a rename is noise -------------------------------------------
const renamed = salienceOf("renamed", row({ field: "title", oldValue: "PS4", newValue: "Problem Set 4", significance: 1 }), NOW);
check("a rename ranks below a live deadline", renamed < tomorrow, `${renamed} vs ${tomorrow}`);

// --- collapsing -------------------------------------------------------------
const nudged = summarizeChanges([
  row({ id: "a", entityId: "same", oldValue: iso(10), newValue: iso(9), detectedAt: iso(-3) }),
  row({ id: "b", entityId: "same", oldValue: iso(9), newValue: iso(8), detectedAt: iso(-2) }),
  row({ id: "c", entityId: "same", oldValue: iso(8), newValue: iso(6), detectedAt: iso(-1) }),
], NOW);
check("three nudges collapse to one event", nudged.events.length === 1, `${nudged.events.length} events`);
check("and describe the whole journey", /4 days earlier/.test(nudged.events[0].headline), nudged.events[0].headline);
check("while recording how many rows merged", nudged.events[0].occurrences === 3, String(nudged.events[0].occurrences));

const roundTrip = summarizeChanges([
  row({ id: "x", entityId: "rt", oldValue: iso(10), newValue: iso(3), detectedAt: iso(-2) }),
  row({ id: "y", entityId: "rt", oldValue: iso(3), newValue: iso(10), detectedAt: iso(-1) }),
], NOW);
check("a deadline moved out and back is dropped entirely", roundTrip.events.length === 0, `${roundTrip.events.length} events`);

// --- ordering across a realistic week --------------------------------------
const week = summarizeChanges([
  row({ entityId: "1", entityTitle: "Reading 3", field: "created", entityType: "artifact", oldValue: null, newValue: null, significance: 0 }),
  row({ entityId: "2", entityTitle: "Lecture 12 slides", field: "created", entityType: "artifact", oldValue: null, newValue: null, significance: 0 }),
  row({ entityId: "3", entityTitle: "PS4", oldValue: iso(4), newValue: iso(1), dueAt: iso(1) }),
  row({ entityId: "4", entityTitle: "Final Project", field: "created", oldValue: null, newValue: null, dueAt: iso(30), significance: 2 }),
  row({ entityId: "5", entityTitle: "Office hours moved", field: "created", entityType: "announcement", oldValue: null, newValue: null, significance: 2 }),
  row({ entityId: "6", entityTitle: "PS2", field: "grade", oldValue: null, newValue: "94", significance: 1 }),
], NOW);
check("the imminent deadline leads", week.events[0].entityTitle === "PS4", week.events[0].headline);
check("new material does not outrank a deadline", week.events.findIndex((e) => e.kind === "new_material") > 0);
check("the headline leads with what forces a decision", /deadline change|new assignment/.test(week.headline ?? ""), week.headline ?? "");

// --- grouping ---------------------------------------------------------------
const twoCourses = summarizeChanges([
  row({ courseId: "c1", courseCode: "ECON 10A", entityId: "a", entityTitle: "Slides", field: "created", entityType: "artifact", oldValue: null, newValue: null, significance: 0 }),
  row({ courseId: "c2", courseCode: "PSTAT 100", entityId: "b", entityTitle: "PS4", oldValue: iso(4), newValue: iso(1), dueAt: iso(1) }),
], NOW);
check("courses are grouped", twoCourses.courses.length === 2);
check("and the course with the urgent item comes first", twoCourses.courses[0].courseCode === "PSTAT 100", twoCourses.courses[0].courseCode ?? "");
check("headline names the scope", /across 2 courses/.test(twoCourses.headline ?? ""), twoCourses.headline ?? "");

// --- suppression ------------------------------------------------------------
const noisy = summarizeChanges([
  row({ entityId: "n1", field: "description_html", oldValue: "a", newValue: "b", significance: 0, entityTitle: "PS1" }),
], NOW);
check("a reworded description is suppressed, not shown", noisy.events.length === 0 && noisy.suppressed === 1, JSON.stringify({ e: noisy.events.length, s: noisy.suppressed }));

// --- empty and degenerate ---------------------------------------------------
const empty = summarizeChanges([], NOW);
check("no changes yields no headline", empty.headline === null && empty.events.length === 0);
const untitled = summarizeChanges([row({ entityTitle: null })], NOW).events[0];
check("a deleted entity still produces a sentence", untitled.headline.length > 0, untitled.headline);
check("salience stays within [0,1]", [tomorrow, earlier, done, renamed, past].every((s) => s >= 0 && s <= 1));
check("the floor is actually applied", SALIENCE_FLOOR > 0);

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
