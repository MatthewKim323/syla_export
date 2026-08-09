/**
 * Cross-course workload intelligence.
 *
 * The one thing Syla can do that no single-course tool can: see every class at
 * once. A Canvas calendar shows a student twelve dated items and leaves them to
 * work out which week ruins them. This works that out.
 *
 * Three ideas do most of the work here, and each exists because the obvious
 * version is wrong:
 *
 *   1. Points are not comparable across courses. Measured on real courses, a
 *      statistics class totalled 540 points across twelve items while an
 *      economics class totalled 40 across two. A 20-point economics midterm is
 *      half that course's grade; a 20-point statistics lab is under four
 *      percent. Ranking by raw points calls them equal. Weight is share of the
 *      course it belongs to.
 *
 *   2. Severity is relative to the student, not absolute. Someone taking six
 *      courses always has four deadlines a week, and telling them that every
 *      week is noise. The signal is deviation from their own normal.
 *
 *   3. A pile-up inside one course is ordinary; the same pile-up spanning three
 *      courses is the thing nobody sees coming, because each course's own page
 *      looks reasonable.
 *
 * Deterministic and free, like change intelligence and for the same reason:
 * this runs for every student on every dashboard load, and arithmetic over
 * dates beats a model that has to be told what day it is.
 */

export interface WorkloadItem {
  id: string;
  courseId: string;
  courseCode: string | null;
  title: string;
  /** ISO. Undated work cannot collide with anything and is excluded upstream. */
  dueAt: string;
  pointsPossible: number | null;
  submitted: boolean;
  htmlUrl?: string | null;
}

export interface WeightedItem extends WorkloadItem {
  /** Share of its own course's total points, 0 to 1. */
  weight: number;
}

export interface Collision {
  start: string;
  end: string;
  items: WeightedItem[];
  courses: string[];
  /** Combined weight. 1.0 means a full course's grade lands in this window. */
  load: number;
  /** How far above the student's normal week this is. */
  severity: "watch" | "heavy" | "severe";
  headline: string;
}

export interface WeekLoad {
  weekStart: string;
  items: WeightedItem[];
  load: number;
}

export interface QuietWindow {
  start: string;
  end: string;
  days: number;
}

export interface WorkloadAnalysis {
  headline: string | null;
  collisions: Collision[];
  weeks: WeekLoad[];
  quietWindows: QuietWindow[];
  nextDeadline: WeightedItem | null;
  /** Median weekly load, the baseline severity is measured against. */
  baselineLoad: number;
  openItems: number;
}

const DAY_MS = 86_400_000;

/** Deadlines this close together compete for the same evenings. */
const COLLISION_WINDOW_HOURS = 72;

/** A gap at least this long is worth naming as a chance to get ahead. */
const QUIET_MIN_DAYS = 4;

function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** Monday-based week start, in UTC so the buckets are stable. */
function startOfWeek(d: Date): Date {
  const day = startOfUtcDay(d);
  const dow = (day.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(day.getTime() - dow * DAY_MS);
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  // Both indices are in range: the empty case returned above, and `mid - 1` is
  // only read when the length is even, which means the length is at least 2.
  const hi = s[mid]!;
  return s.length % 2 ? hi : (s[mid - 1]! + hi) / 2;
}

function fmtDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Weight each item by share of its own course.
 *
 * Items worth zero points, or with no points recorded at all, still consume a
 * student's week. Canvas is full of both: ungraded project outlines, labs whose
 * points were never entered. They get the course's median non-zero weight, so
 * they count as ordinary work rather than vanishing.
 */
export function weighItems(items: WorkloadItem[]): WeightedItem[] {
  const totals = new Map<string, number>();
  const positives = new Map<string, number[]>();

  for (const it of items) {
    const pts = it.pointsPossible ?? 0;
    totals.set(it.courseId, (totals.get(it.courseId) ?? 0) + pts);
    if (pts > 0) {
      const list = positives.get(it.courseId) ?? [];
      list.push(pts);
      positives.set(it.courseId, list);
    }
  }

  return items.map((it) => {
    const total = totals.get(it.courseId) ?? 0;
    const pts = it.pointsPossible ?? 0;

    if (total > 0 && pts > 0) {
      return { ...it, weight: pts / total };
    }

    // No usable points. Fall back to what a typical item in this course is
    // worth, and to a flat share when the course has no points at all.
    const peers = positives.get(it.courseId) ?? [];
    if (total > 0 && peers.length) {
      return { ...it, weight: median(peers) / total };
    }
    const courseItems = items.filter((o) => o.courseId === it.courseId).length || 1;
    return { ...it, weight: 1 / courseItems };
  });
}

export interface DayGroup {
  /** ISO instant at UTC midnight, so the key is stable across renders. */
  day: string;
  items: WeightedItem[];
}

/**
 * Everything still open in the next N days, grouped by the day it is due.
 *
 * This is what the semester page reads. The deliberate decision behind it
 * (docs/OVERHAUL.md §0.1) is that a grouped list beats a timeline as long as
 * something states the density, because the only thing a timeline does better
 * is make a pile-up visible as a shape. `analyzeWorkload` already computes that
 * pile-up, so the list carries the collision headline and the timeline can wait
 * until a real corpus proves it is needed.
 *
 * Submitted work is excluded. It is not "due"; it is done, and a list of things
 * a student has already handed in is exactly the noise Canvas already gives
 * them.
 *
 * Days with nothing due are omitted rather than rendered empty. A fortnight of
 * blank rows to show three deadlines buries the three deadlines.
 */
export function upcomingByDay(
  items: WeightedItem[],
  now: Date,
  horizonDays: number
): DayGroup[] {
  const end = now.getTime() + horizonDays * DAY_MS;
  const groups = new Map<string, WeightedItem[]>();

  for (const it of items) {
    if (it.submitted) continue;
    const due = new Date(it.dueAt).getTime();
    // Anything already past is history, and the past-due surface is its own
    // thing: mixing them puts a missed deadline in the middle of a plan.
    if (due < now.getTime() || due > end) continue;

    const key = startOfUtcDay(new Date(due)).toISOString();
    const list = groups.get(key) ?? [];
    list.push(it);
    groups.set(key, list);
  }

  return [...groups.entries()]
    .map(([day, list]) => ({
      day,
      items: list.sort((a, b) => a.dueAt.localeCompare(b.dueAt)),
    }))
    .sort((a, b) => a.day.localeCompare(b.day));
}

/**
 * Work whose deadline has passed and which was never submitted.
 *
 * Kept separate from upcoming on purpose, and newest first: the useful question
 * about missed work is "what did I just miss", not "what did I miss in week
 * two".
 */
export function pastDue(items: WeightedItem[], now: Date, withinDays = 30): WeightedItem[] {
  const floor = now.getTime() - withinDays * DAY_MS;
  return items
    .filter((it) => {
      if (it.submitted) return false;
      const due = new Date(it.dueAt).getTime();
      return due < now.getTime() && due >= floor;
    })
    .sort((a, b) => b.dueAt.localeCompare(a.dueAt));
}

/**
 * Find windows where several deadlines land together.
 *
 * Anchored on each item and looking forward, rather than on fixed calendar
 * weeks. A Friday and the following Monday are three days apart and ruin one
 * weekend, but sit in different weeks and a week-bucketed view never shows it.
 */
export function findCollisions(
  items: WeightedItem[],
  now: Date,
  baselineLoad: number
): Collision[] {
  const upcoming = items
    .filter((i) => !i.submitted && new Date(i.dueAt).getTime() >= now.getTime())
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());

  const windowMs = COLLISION_WINDOW_HOURS * 60 * 60 * 1000;
  const found: Collision[] = [];
  const claimed = new Set<string>();

  for (const anchor of upcoming) {
    if (claimed.has(anchor.id)) continue;

    const start = new Date(anchor.dueAt).getTime();
    const group = upcoming.filter((o) => {
      const t = new Date(o.dueAt).getTime();
      return t >= start && t <= start + windowMs;
    });

    if (group.length < 2) continue;

    const courses = [...new Set(group.map((g) => g.courseCode ?? g.courseId))];
    const load = group.reduce((s, g) => s + g.weight, 0);

    // A single course stacking its own work is ordinary and its own page shows
    // it. The cross-course pile-up is the one nobody sees coming.
    if (courses.length < 2) continue;

    for (const g of group) claimed.add(g.id);

    const severity: Collision["severity"] =
      load >= Math.max(baselineLoad * 2.5, 0.35)
        ? "severe"
        : load >= Math.max(baselineLoad * 1.5, 0.2)
          ? "heavy"
          : "watch";

    // Load is a sum of per-course shares, so it exceeds 1 whenever two courses
    // both have a lot riding on the same window. Reporting it as "X% of a
    // course's grade" produced "about 200%", which is meaningless. Expressed
    // against the student's own median week it is both bounded in meaning and
    // the thing they actually want to know: is this worse than normal, and by
    // how much.
    const ratio = baselineLoad > 0 ? load / baselineLoad : 0;
    // Capped, because early in a semester the baseline is drawn from very few
    // weeks and the honest arithmetic produces "roughly 20.0x your usual week",
    // which reads as a bug rather than a warning. Past 4x the exact multiple
    // stops carrying information anyway: it is simply a bad week.
    const comparison =
      ratio >= 4
        ? ", far heavier than your usual week"
        : ratio >= 1.3
          ? `, roughly ${ratio.toFixed(1)}x your usual week`
          : "";

    // The group always contains the anchor and at least one more item, so the
    // last element exists. Falling back to the anchor keeps a one-item group
    // describing itself rather than throwing, if that ever stops being true.
    const last = group.at(-1) ?? anchor;

    found.push({
      start: anchor.dueAt,
      end: last.dueAt,
      items: group,
      courses,
      load: Number(load.toFixed(4)),
      severity,
      headline:
        `${group.length} deadlines across ${courses.length} courses between ` +
        `${fmtDay(anchor.dueAt)} and ${fmtDay(last.dueAt)}` +
        comparison,
    });
  }

  return found.sort((a, b) => b.load - a.load);
}

function bucketWeeks(items: WeightedItem[]): WeekLoad[] {
  const weeks = new Map<string, WeekLoad>();
  for (const it of items) {
    const key = startOfWeek(new Date(it.dueAt)).toISOString();
    const week = weeks.get(key) ?? { weekStart: key, items: [], load: 0 };
    week.items.push(it);
    week.load = Number((week.load + it.weight).toFixed(4));
    weeks.set(key, week);
  }
  return [...weeks.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
}

/** Stretches with no deadlines at all, which is when getting ahead is possible. */
function findQuietWindows(items: WeightedItem[], now: Date, horizonDays: number): QuietWindow[] {
  const upcoming = items
    .filter((i) => !i.submitted && new Date(i.dueAt).getTime() >= now.getTime())
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());

  const horizonEnd = now.getTime() + horizonDays * DAY_MS;
  const out: QuietWindow[] = [];
  let cursor = now.getTime();

  for (const it of upcoming) {
    const due = new Date(it.dueAt).getTime();
    const gapDays = (due - cursor) / DAY_MS;
    if (gapDays >= QUIET_MIN_DAYS) {
      out.push({
        start: new Date(cursor).toISOString(),
        end: it.dueAt,
        days: Math.floor(gapDays),
      });
    }
    cursor = Math.max(cursor, due);
  }

  if ((horizonEnd - cursor) / DAY_MS >= QUIET_MIN_DAYS) {
    out.push({
      start: new Date(cursor).toISOString(),
      end: new Date(horizonEnd).toISOString(),
      days: Math.floor((horizonEnd - cursor) / DAY_MS),
    });
  }

  return out;
}

function buildHeadline(
  collisions: Collision[],
  next: WeightedItem | null,
  openItems: number,
  now: Date
): string | null {
  if (!openItems) return null;

  const worst = collisions[0];
  if (worst && worst.severity !== "watch") {
    return worst.headline + ".";
  }

  if (next) {
    const days = Math.ceil((new Date(next.dueAt).getTime() - now.getTime()) / DAY_MS);
    const when = days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
    return `${openItems} open item${openItems === 1 ? "" : "s"}. Next is ${next.title}${
      next.courseCode ? ` (${next.courseCode})` : ""
    }, due ${when}.`;
  }

  return `${openItems} open item${openItems === 1 ? "" : "s"}.`;
}

/**
 * Analyse the whole semester at once.
 *
 * `now` is injected so this is testable and so a replay gets the pressure that
 * applied at the time.
 */
export function analyzeWorkload(
  items: WorkloadItem[],
  now: Date = new Date(),
  horizonDays = 45
): WorkloadAnalysis {
  const weighted = weighItems(items);

  // The baseline is drawn from the whole semester, submitted work included.
  // Using only what is left would shrink the baseline as the term goes on and
  // make every remaining week look like a crisis.
  const allWeeks = bucketWeeks(weighted);
  const baselineLoad = Number(median(allWeeks.map((w) => w.load)).toFixed(4));

  const open = weighted.filter(
    (i) => !i.submitted && new Date(i.dueAt).getTime() >= now.getTime()
  );
  const upcomingWeeks = bucketWeeks(open).filter(
    (w) => new Date(w.weekStart).getTime() >= startOfWeek(now).getTime()
  );

  const collisions = findCollisions(weighted, now, baselineLoad);
  const nextDeadline =
    [...open].sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())[0] ?? null;

  return {
    headline: buildHeadline(collisions, nextDeadline, open.length, now),
    collisions,
    weeks: upcomingWeeks,
    // A quiet window only means something against work that exists. With
    // nothing open the honest arithmetic reports "45 clear days", which is not
    // a planning opportunity, it is a finished term.
    quietWindows: open.length ? findQuietWindows(weighted, now, horizonDays) : [],
    nextDeadline,
    baselineLoad,
    openItems: open.length,
  };
}
