import "server-only";
import { summarizeChanges, type ChangeDigest, type ChangeRow } from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Load change rows and hand them to the digest.
 *
 * The join is the point. A raw row says `assignment.due_at moved`, and without
 * the entity's title it is unreadable, without its current deadline the
 * salience model cannot tell an emergency from an FYI, and without
 * submitted_at it will shout about work already handed in.
 *
 * Two queries rather than a nested select: PostgREST cannot join `changes` to
 * three different entity tables through one polymorphic `entity_id`, and
 * fetching titles per row would be N+1 on the hot path.
 */
export async function loadChangeDigest(options: {
  userId: string;
  days: number;
  courseIds?: string[] | null;
  now?: Date;
}): Promise<ChangeDigest> {
  const { userId, days, courseIds = null, now = new Date() } = options;
  const admin = createAdminClient();

  const since = new Date(now.getTime() - days * 86_400_000).toISOString();

  let q = admin
    .from("changes")
    .select("id, course_id, entity_type, entity_id, field, old_value, new_value, significance, detected_at, courses(code)")
    .eq("user_id", userId)
    .gte("detected_at", since)
    .order("detected_at", { ascending: false })
    // Generous: collapsing happens after loading, and a semester of noise still
    // has to fit in one pass for the digest to be honest about totals.
    .limit(500);
  if (courseIds?.length) q = q.in("course_id", courseIds);

  const { data: raw } = await q;
  if (!raw?.length) return summarizeChanges([], now);

  // Resolve titles and deadlines in one round trip per entity type.
  const idsByType = new Map<string, Set<string>>();
  for (const r of raw) {
    if (!r.entity_id) continue;
    const set = idsByType.get(r.entity_type) ?? new Set<string>();
    set.add(r.entity_id as string);
    idsByType.set(r.entity_type, set);
  }

  interface Meta {
    title: string | null;
    dueAt?: string | null;
    submittedAt?: string | null;
    htmlUrl?: string | null;
  }
  const meta = new Map<string, Meta>();

  const assignmentIds = [...(idsByType.get("assignment") ?? [])];
  if (assignmentIds.length) {
    const { data } = await admin
      .from("assignments")
      .select("id, title, due_at, submitted_at, html_url")
      .eq("user_id", userId)
      .in("id", assignmentIds);
    for (const a of data ?? []) {
      meta.set(a.id as string, {
        title: a.title as string,
        dueAt: a.due_at as string | null,
        submittedAt: a.submitted_at as string | null,
        htmlUrl: a.html_url as string | null,
      });
    }
  }

  const announcementIds = [...(idsByType.get("announcement") ?? [])];
  if (announcementIds.length) {
    const { data } = await admin
      .from("announcements")
      .select("id, title, html_url")
      .eq("user_id", userId)
      .in("id", announcementIds);
    for (const a of data ?? []) {
      meta.set(a.id as string, { title: a.title as string, htmlUrl: a.html_url as string | null });
    }
  }

  const artifactIds = [...(idsByType.get("artifact") ?? [])];
  if (artifactIds.length) {
    const { data } = await admin
      .from("artifacts")
      .select("id, title, source_url")
      .eq("user_id", userId)
      .in("id", artifactIds);
    for (const a of data ?? []) {
      meta.set(a.id as string, { title: a.title as string, htmlUrl: a.source_url as string | null });
    }
  }

  const rows: ChangeRow[] = raw.map((r) => {
    const c = r.courses as unknown;
    const code = Array.isArray(c)
      ? (c[0] as { code?: string })?.code
      : (c as { code?: string } | null)?.code;
    const m = r.entity_id ? meta.get(r.entity_id as string) : undefined;

    return {
      id: r.id as string,
      courseId: r.course_id as string,
      courseCode: code ?? null,
      entityType: r.entity_type as string,
      entityId: (r.entity_id as string) ?? null,
      // Null when the entity was deleted after the change was recorded. The
      // digest still produces a sentence, because "something moved" is better
      // than dropping a real event on a join miss.
      entityTitle: m?.title ?? null,
      field: r.field as string,
      oldValue: r.old_value as string | null,
      newValue: r.new_value as string | null,
      significance: r.significance as number,
      detectedAt: r.detected_at as string,
      dueAt: m?.dueAt ?? null,
      submittedAt: m?.submittedAt ?? null,
      htmlUrl: m?.htmlUrl ?? null,
    };
  });

  return summarizeChanges(rows, now);
}
