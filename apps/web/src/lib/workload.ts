import "server-only";
import {
  analyzeWorkload,
  pastDue,
  upcomingByDay,
  weighItems,
  type Collision,
  type DayGroup,
  type WeightedItem,
  type WorkloadAnalysis,
  type WorkloadItem,
} from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Load every dated assignment across a student's courses.
 *
 * Deliberately not scoped to a course by default. The entire value of this is
 * that it sees all of them: a collision between two courses is invisible from
 * inside either one, which is exactly why Canvas never shows it.
 *
 * Undated work is excluded rather than guessed at. It cannot collide with
 * anything, and inventing a date for it would put fiction into the one view a
 * student is meant to plan from.
 */
async function loadItems(userId: string, courseIds?: string[] | null): Promise<WorkloadItem[]> {
  const admin = createAdminClient();

  let q = admin
    .from("assignments")
    .select("id, course_id, title, due_at, points_possible, submitted_at, html_url, courses(code)")
    .eq("user_id", userId)
    .not("due_at", "is", null)
    .order("due_at");
  if (courseIds?.length) q = q.in("course_id", courseIds);

  const { data } = await q;

  return (data ?? []).map((a) => {
    const c = a.courses as unknown;
    const code = Array.isArray(c)
      ? (c[0] as { code?: string })?.code
      : (c as { code?: string } | null)?.code;
    return {
      id: a.id as string,
      courseId: a.course_id as string,
      courseCode: code ?? null,
      title: a.title as string,
      dueAt: a.due_at as string,
      pointsPossible: a.points_possible as number | null,
      submitted: Boolean(a.submitted_at),
      htmlUrl: a.html_url as string | null,
    };
  });
}

export async function loadWorkload(options: {
  userId: string;
  courseIds?: string[] | null;
  now?: Date;
}): Promise<WorkloadAnalysis> {
  const { userId, courseIds = null, now = new Date() } = options;
  return analyzeWorkload(await loadItems(userId, courseIds), now);
}

export interface SemesterPlan {
  /** Upcoming work, grouped by the day it is due. */
  days: DayGroup[];
  /** Deadlines that passed with nothing submitted. */
  missed: WeightedItem[];
  /** The tightest pile-up, or null on a calm fortnight. Drives the density line. */
  densest: Collision | null;
  /** Everything still open in the horizon, for a count. */
  openInHorizon: number;
  horizonDays: number;
}

/**
 * Everything the semester page's plan band needs, from one query.
 *
 * The analysis and the list are computed from the same rows rather than from
 * two round trips, because they must agree. A list showing three deadlines
 * above a headline that counts four is worse than either alone.
 */
export async function loadSemesterPlan(options: {
  userId: string;
  courseIds?: string[] | null;
  horizonDays?: number;
  now?: Date;
}): Promise<SemesterPlan> {
  const { userId, courseIds = null, horizonDays = 14, now = new Date() } = options;

  const items = weighItems(await loadItems(userId, courseIds));
  const days = upcomingByDay(items, now, horizonDays);
  const analysis = analyzeWorkload(items, now);

  // The densest window is only worth naming when it falls inside the horizon
  // the student is looking at. A collision three weeks out is true and not
  // what this band is for.
  const end = now.getTime() + horizonDays * 86_400_000;
  const densest =
    analysis.collisions.find((c) => new Date(c.start).getTime() <= end) ?? null;

  return {
    days,
    missed: pastDue(items, now, 30),
    densest,
    openInHorizon: days.reduce((n, d) => n + d.items.length, 0),
    horizonDays,
  };
}
