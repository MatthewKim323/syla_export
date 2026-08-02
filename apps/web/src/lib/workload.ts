import "server-only";
import { analyzeWorkload, type WorkloadAnalysis, type WorkloadItem } from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Load every dated assignment across a student's courses and analyse the whole
 * semester at once.
 *
 * Deliberately not scoped to a course by default. The entire value of this is
 * that it sees all of them: a collision between two courses is invisible from
 * inside either one, which is exactly why Canvas never shows it.
 *
 * Undated work is excluded rather than guessed at. It cannot collide with
 * anything, and inventing a date for it would put fiction into the one view a
 * student is meant to plan from.
 */
export async function loadWorkload(options: {
  userId: string;
  courseIds?: string[] | null;
  now?: Date;
}): Promise<WorkloadAnalysis> {
  const { userId, courseIds = null, now = new Date() } = options;
  const admin = createAdminClient();

  let q = admin
    .from("assignments")
    .select("id, course_id, title, due_at, points_possible, submitted_at, html_url, courses(code)")
    .eq("user_id", userId)
    .not("due_at", "is", null)
    .order("due_at");
  if (courseIds?.length) q = q.in("course_id", courseIds);

  const { data } = await q;

  const items: WorkloadItem[] = (data ?? []).map((a) => {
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

  return analyzeWorkload(items, now);
}
