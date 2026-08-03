/**
 * Change intelligence.
 *
 * A `changes` row is a database fact: `assignment.due_at, "2026-05-01T..." ->
 * "2026-04-28T..."`. A student needs a sentence: "Problem Set 4 moved three
 * days earlier, now due Tuesday." This turns one into the other, and decides
 * which of them are worth saying at all.
 *
 * The hard part is not formatting. It is that "what changed" is worthless if it
 * is a changelog. Twelve rows of equal weight is the same as no information: a
 * student scans it once, finds nothing actionable, and never opens it again.
 * The value is entirely in the ordering, so most of this file is the salience
 * model rather than the prose.
 *
 * Deterministic and free. No model call anywhere in here. Change summarisation
 * runs on every sync for every student, so a per-row LLM call would be a
 * recurring cost on the least differentiated part of the product, and the
 * ranking below is a better judge of urgency than a model without a calendar.
 */

export type ChangeKind =
  | "deadline_moved"
  | "deadline_set"
  | "new_assignment"
  | "new_announcement"
  | "new_material"
  | "graded"
  | "points_changed"
  | "rubric_changed"
  | "published"
  | "unpublished"
  | "renamed"
  | "other";

export interface ChangeRow {
  id: string;
  courseId: string;
  courseCode: string | null;
  entityType: string;
  entityId: string | null;
  /** Joined from the entity. Null when the entity has since been deleted. */
  entityTitle: string | null;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  significance: number;
  detectedAt: string;
  /** The entity's current deadline, for judging how much a change matters. */
  dueAt?: string | null;
  /** Set when the student has already submitted. */
  submittedAt?: string | null;
  htmlUrl?: string | null;
}

export interface ChangeEvent {
  kind: ChangeKind;
  courseId: string;
  courseCode: string | null;
  entityType: string;
  entityId: string | null;
  entityTitle: string | null;
  /** One sentence, already readable. */
  headline: string;
  /** Optional second line: what it means for the student. */
  detail: string | null;
  /** 0 to 1. Drives ordering and what is worth surfacing at all. */
  salience: number;
  detectedAt: string;
  /** How many raw rows collapsed into this event. */
  occurrences: number;
  dueAt: string | null;
  htmlUrl: string | null;
}

export interface CourseChanges {
  courseId: string;
  courseCode: string | null;
  events: ChangeEvent[];
  /** Highest salience in the group, so courses can be ordered too. */
  topSalience: number;
}

export interface ChangeDigest {
  /** One line for the whole period, or null when nothing is worth saying. */
  headline: string | null;
  courses: CourseChanges[];
  events: ChangeEvent[];
  totalRows: number;
  /** Rows deliberately not shown, so the caller can say "and 9 minor edits". */
  suppressed: number;
}

const DAY_MS = 86_400_000;

// --- classification ---------------------------------------------------------

function classify(row: ChangeRow): ChangeKind {
  if (row.field === "created") {
    if (row.entityType === "assignment") return "new_assignment";
    if (row.entityType === "announcement") return "new_announcement";
    return "new_material";
  }
  switch (row.field) {
    case "due_at":
    case "lock_at":
      return row.oldValue ? "deadline_moved" : "deadline_set";
    case "grade":
    case "score":
      return "graded";
    case "points_possible":
      return "points_changed";
    case "rubric_json":
      return "rubric_changed";
    case "workflow_state":
      return row.newValue === "published" ? "published" : "unpublished";
    case "title":
      return "renamed";
    default:
      return "other";
  }
}

// --- formatting -------------------------------------------------------------

function fmtDate(iso: string | null, now: Date): string {
  if (!iso) return "no date";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "an unreadable date";

  const days = Math.round((d.getTime() - now.getTime()) / DAY_MS);
  const weekday = d.toLocaleDateString("en-US", { weekday: "long" });
  const date = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  // Inside a week the weekday is what a student actually plans by.
  if (days > 1 && days < 7) return weekday;
  return date;
}

/** "three days earlier", "two hours later". Direction is the point. */
function describeShift(oldIso: string, newIso: string): string | null {
  const from = new Date(oldIso).getTime();
  const to = new Date(newIso).getTime();
  if (Number.isNaN(from) || Number.isNaN(to)) return null;

  const deltaMs = to - from;
  const direction = deltaMs < 0 ? "earlier" : "later";
  const abs = Math.abs(deltaMs);

  if (abs < 60 * 60 * 1000) {
    const mins = Math.round(abs / 60_000);
    return mins < 5 ? null : `${mins} minutes ${direction}`;
  }
  if (abs < DAY_MS) {
    const hours = Math.round(abs / (60 * 60 * 1000));
    return `${hours} hour${hours === 1 ? "" : "s"} ${direction}`;
  }
  const days = Math.round(abs / DAY_MS);
  return `${days} day${days === 1 ? "" : "s"} ${direction}`;
}

function titleOf(row: ChangeRow): string {
  return row.entityTitle?.trim() || "An item";
}

function headlineFor(kind: ChangeKind, row: ChangeRow, now: Date): { headline: string; detail: string | null } {
  const title = titleOf(row);

  switch (kind) {
    case "deadline_moved": {
      const shift = row.oldValue && row.newValue ? describeShift(row.oldValue, row.newValue) : null;
      if (!row.newValue) {
        return {
          headline: `${title} no longer has a due date`,
          detail: "The deadline was removed in Canvas.",
        };
      }
      const when = fmtDate(row.newValue, now);
      return {
        headline: shift
          ? `${title} moved ${shift}, now due ${when}`
          : `${title} is now due ${when}`,
        detail: row.oldValue ? `Previously ${fmtDate(row.oldValue, now)}.` : null,
      };
    }

    case "deadline_set":
      return {
        headline: `${title} now has a due date: ${fmtDate(row.newValue, now)}`,
        detail: null,
      };

    case "new_assignment":
      return {
        headline: row.dueAt
          ? `New assignment: ${title}, due ${fmtDate(row.dueAt, now)}`
          : `New assignment: ${title}`,
        detail: null,
      };

    case "new_announcement":
      return { headline: `Announcement: ${title}`, detail: null };

    case "new_material":
      return { headline: `New material: ${title}`, detail: null };

    case "graded": {
      // A grade appearing is the news. What it is, is between them and Canvas.
      const value = row.newValue?.trim();
      return {
        headline: value ? `${title} was graded: ${value}` : `${title} was graded`,
        detail: null,
      };
    }

    case "points_changed":
      return {
        headline: `${title} is now worth ${row.newValue ?? "an unstated number of"} points`,
        detail: row.oldValue ? `Was ${row.oldValue}.` : null,
      };

    case "rubric_changed":
      return {
        headline: `The rubric for ${title} changed`,
        detail: "Grading criteria moved after the assignment was posted. Worth re-reading.",
      };

    case "published":
      return { headline: `${title} was published`, detail: null };

    case "unpublished":
      return { headline: `${title} was withdrawn`, detail: null };

    case "renamed":
      return {
        headline: `${row.oldValue ?? "An item"} was renamed to ${row.newValue ?? title}`,
        detail: null,
      };

    default:
      return { headline: `${title}: ${row.field} changed`, detail: null };
  }
}

// --- salience ---------------------------------------------------------------

/** Base weight per kind, before any context is applied. */
const BASE: Record<ChangeKind, number> = {
  deadline_moved: 0.9,
  new_assignment: 0.85,
  rubric_changed: 0.8,
  deadline_set: 0.7,
  new_announcement: 0.65,
  graded: 0.6,
  points_changed: 0.55,
  published: 0.45,
  new_material: 0.4,
  unpublished: 0.4,
  renamed: 0.2,
  other: 0.15,
};

/**
 * How much sooner a deadline makes something matter.
 *
 * A deadline moving is not one fact, it is two: that it moved, and when it now
 * lands. A problem set that moved to tomorrow is an emergency; the same shift
 * on something due in six weeks is an FYI. Without this the two sort
 * identically and the feature becomes a changelog again.
 */
function urgencyFromDue(dueAt: string | null | undefined, now: Date): number {
  if (!dueAt) return 0;
  const days = (new Date(dueAt).getTime() - now.getTime()) / DAY_MS;
  if (Number.isNaN(days)) return 0;
  if (days < 0) return 0; // already passed: nothing to act on
  if (days <= 1) return 1;
  if (days <= 3) return 0.75;
  if (days <= 7) return 0.5;
  if (days <= 14) return 0.25;
  return 0.1;
}

/** Recent news outranks old news, but never enough to bury a live deadline. */
function recencyWeight(detectedAt: string, now: Date): number {
  const days = (now.getTime() - new Date(detectedAt).getTime()) / DAY_MS;
  if (Number.isNaN(days)) return 0.5;
  if (days <= 1) return 1;
  if (days <= 3) return 0.85;
  if (days <= 7) return 0.7;
  return 0.5;
}

export function salienceOf(kind: ChangeKind, row: ChangeRow, now: Date): number {
  let score = BASE[kind];

  const urgency = urgencyFromDue(row.dueAt ?? row.newValue, now);

  // Deadlines and new work are judged by when they land. Everything else is
  // judged on its own terms, so a rubric change does not get quiet just
  // because the assignment is far away.
  if (kind === "deadline_moved" || kind === "deadline_set" || kind === "new_assignment") {
    score = score * (0.45 + 0.55 * urgency);

    // Moving earlier costs a student time they had already planned around.
    // Moving later never hurts, and treating both the same is how an alert
    // that matters gets lost among ones that do not.
    if (kind === "deadline_moved" && row.oldValue && row.newValue) {
      const moved = new Date(row.newValue).getTime() - new Date(row.oldValue).getTime();
      if (moved < 0) score = Math.min(1, score * 1.35);
      else score *= 0.75;
    }
  }

  // Already handed in. The deadline is now trivia.
  if (row.submittedAt && (kind === "deadline_moved" || kind === "deadline_set")) {
    score *= 0.25;
  }

  score *= recencyWeight(row.detectedAt, now);

  // The recorded significance is a coarse prior set at ingest. Let it nudge
  // rather than decide, since it knows the field but not the calendar.
  if (row.significance >= 2) score = Math.min(1, score * 1.15);
  if (row.significance === 0) score *= 0.85;

  return Math.max(0, Math.min(1, Number(score.toFixed(4))));
}

// --- collapsing -------------------------------------------------------------

/**
 * Collapse repeated edits to the same field of the same entity.
 *
 * An instructor who nudges a deadline three times across a week produces three
 * rows, and a student wants one: where it started and where it ended up. The
 * earliest old value and the latest new value describe the whole journey, and
 * everything between them is noise.
 *
 * A field that ends where it began is dropped outright. Canvas moving a
 * deadline out and back is not something anyone needs to hear about.
 */
function collapse(rows: ChangeRow[]): ChangeRow[] {
  const groups = new Map<string, ChangeRow[]>();
  for (const row of rows) {
    const key = `${row.entityType}:${row.entityId ?? row.entityTitle}:${row.field}`;
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }

  const out: ChangeRow[] = [];
  for (const list of groups.values()) {
    const sorted = [...list].sort(
      (a, b) => new Date(a.detectedAt).getTime() - new Date(b.detectedAt).getTime()
    );
    const first = sorted[0];
    const last = sorted.at(-1);
    // A group only exists because a row was put in it, so this cannot fire.
    if (!first || !last) continue;

    if (sorted.length === 1) {
      out.push(first);
      continue;
    }

    const merged: ChangeRow = {
      ...last,
      oldValue: first.oldValue,
      newValue: last.newValue,
      significance: Math.max(...sorted.map((r) => r.significance)),
    };

    const unchanged =
      merged.oldValue === merged.newValue ||
      (isTimestamp(merged.oldValue) &&
        isTimestamp(merged.newValue) &&
        new Date(merged.oldValue!).getTime() === new Date(merged.newValue!).getTime());
    if (unchanged) continue;

    out.push(merged);
  }
  return out;
}

function isTimestamp(v: string | null): boolean {
  return Boolean(v && !Number.isNaN(new Date(v).getTime()) && /\d{4}-\d{2}-\d{2}/.test(v));
}

// --- digest -----------------------------------------------------------------

/** Below this, a change is counted but not spoken. */
export const SALIENCE_FLOOR = 0.15;

function digestHeadline(events: ChangeEvent[], courses: CourseChanges[]): string | null {
  if (!events.length) return null;

  const deadlines = events.filter(
    (e) => e.kind === "deadline_moved" || e.kind === "deadline_set"
  ).length;
  const assignments = events.filter((e) => e.kind === "new_assignment").length;

  const parts: string[] = [];
  if (assignments) parts.push(`${assignments} new assignment${assignments === 1 ? "" : "s"}`);
  if (deadlines) parts.push(`${deadlines} deadline change${deadlines === 1 ? "" : "s"}`);

  const scope =
    courses.length === 1
      ? ` in ${courses[0]?.courseCode ?? "your course"}`
      : ` across ${courses.length} courses`;

  if (!parts.length) {
    return `${events.length} update${events.length === 1 ? "" : "s"}${scope}.`;
  }
  // The lead is whatever forces a decision, not the total.
  return `${parts.join(" and ")}${scope}.`;
}

/**
 * Turn raw rows into something worth reading.
 *
 * `now` is injected rather than read from the clock so this is testable and so
 * a caller replaying history gets the urgency that applied then.
 */
export function summarizeChanges(rows: ChangeRow[], now: Date = new Date()): ChangeDigest {
  const collapsed = collapse(rows);

  const all: ChangeEvent[] = collapsed.map((row) => {
    const kind = classify(row);
    const { headline, detail } = headlineFor(kind, row, now);
    const occurrences = rows.filter(
      (r) =>
        r.entityType === row.entityType &&
        (r.entityId ?? r.entityTitle) === (row.entityId ?? row.entityTitle) &&
        r.field === row.field
    ).length;

    return {
      kind,
      courseId: row.courseId,
      courseCode: row.courseCode,
      entityType: row.entityType,
      entityId: row.entityId,
      entityTitle: row.entityTitle,
      headline,
      detail,
      salience: salienceOf(kind, row, now),
      detectedAt: row.detectedAt,
      occurrences,
      dueAt: row.dueAt ?? null,
      htmlUrl: row.htmlUrl ?? null,
    };
  });

  const events = all
    .filter((e) => e.salience >= SALIENCE_FLOOR)
    .sort((a, b) => b.salience - a.salience || b.detectedAt.localeCompare(a.detectedAt));

  const byCourse = new Map<string, CourseChanges>();
  for (const e of events) {
    let group = byCourse.get(e.courseId);
    if (!group) {
      group = { courseId: e.courseId, courseCode: e.courseCode, events: [], topSalience: 0 };
      byCourse.set(e.courseId, group);
    }
    group.events.push(e);
    group.topSalience = Math.max(group.topSalience, e.salience);
  }

  const courses = [...byCourse.values()].sort((a, b) => b.topSalience - a.topSalience);

  return {
    headline: digestHeadline(events, courses),
    courses,
    events,
    totalRows: rows.length,
    suppressed: all.length - events.length,
  };
}
