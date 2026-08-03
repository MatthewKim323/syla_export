import "server-only";
import { createClient } from "@/lib/supabase/server";

/**
 * Is Syla working, and if not, what can the student do about it.
 *
 * The fourth of the five questions in docs/OVERHAUL.md §0. Until this existed
 * it was answerable only by counting materials on the dashboard and guessing,
 * which is how a course that failed to index nine PDFs looked exactly like a
 * course that had nine fewer PDFs.
 *
 * Everything here reads through the user-scoped client, so RLS does the
 * isolation. Nothing in this file filters by user_id by hand and nothing should.
 */

export interface CourseHealth {
  courseId: string;
  code: string | null;
  name: string;
  lastSyncedAt: string | null;
  brainStatus: string;
  materials: number;
  pending: number;
  skipped: number;
  failed: number;
  chunks: number;
  embedded: number;
  unembedded: number;
}

export interface SyncRun {
  id: string;
  courseId: string | null;
  courseCode: string | null;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  counts: Record<string, number> | null;
  error: string | null;
}

export interface FailedArtifact {
  id: string;
  courseId: string;
  courseCode: string | null;
  title: string;
  kind: string;
  /** Why it could not be read. The whole reason this row is worth showing. */
  reason: string | null;
  ingestedAt: string;
}

export interface Health {
  courses: CourseHealth[];
  runs: SyncRun[];
  failures: FailedArtifact[];
  totals: {
    materials: number;
    chunks: number;
    embedded: number;
    unembedded: number;
    failed: number;
    skipped: number;
  };
}

export async function loadHealth(): Promise<Health> {
  const supabase = await createClient();

  const { data: courses } = await supabase
    .from("courses")
    .select("id, code, name, brain_status, last_synced_at")
    .order("code", { ascending: true });

  const ids = (courses ?? []).map((c) => c.id as string);
  const codeById = new Map(
    (courses ?? []).map((c) => [c.id as string, (c.code as string | null) ?? null])
  );

  if (!ids.length) {
    return {
      courses: [],
      runs: [],
      failures: [],
      totals: { materials: 0, chunks: 0, embedded: 0, unembedded: 0, failed: 0, skipped: 0 },
    };
  }

  const [{ data: stats }, { data: runs }, { data: failures }] = await Promise.all([
    supabase.from("course_stats").select("*").in("course_id", ids),
    // Twenty is enough to see a pattern and few enough to read. A student
    // debugging a sync cares about this week, not about February.
    supabase
      .from("sync_runs")
      .select("id, course_id, status, started_at, finished_at, counts_json, error")
      .order("started_at", { ascending: false })
      .limit(20),
    supabase
      .from("artifacts")
      .select("id, course_id, title, kind, parse_error, ingested_at")
      .eq("parse_status", "failed")
      .order("ingested_at", { ascending: false })
      .limit(50),
  ]);

  const statsBy = new Map((stats ?? []).map((s) => [s.course_id as string, s]));

  const courseHealth: CourseHealth[] = (courses ?? []).map((c) => {
    const s = statsBy.get(c.id as string);
    const n = (key: string) => Number(s?.[key] ?? 0);
    return {
      courseId: c.id as string,
      code: (c.code as string | null) ?? null,
      name: c.name as string,
      lastSyncedAt: (c.last_synced_at as string | null) ?? null,
      brainStatus: c.brain_status as string,
      materials: n("materials"),
      pending: n("pending"),
      skipped: n("skipped"),
      failed: n("failed"),
      chunks: n("chunks"),
      embedded: n("embedded"),
      unembedded: n("unembedded"),
    };
  });

  const sum = (key: keyof CourseHealth) =>
    courseHealth.reduce((t, c) => t + (typeof c[key] === "number" ? (c[key] as number) : 0), 0);

  return {
    courses: courseHealth,
    runs: (runs ?? []).map((r) => ({
      id: r.id as string,
      courseId: (r.course_id as string | null) ?? null,
      courseCode: r.course_id ? (codeById.get(r.course_id as string) ?? null) : null,
      status: r.status as string,
      startedAt: r.started_at as string,
      finishedAt: (r.finished_at as string | null) ?? null,
      counts: (r.counts_json as Record<string, number> | null) ?? null,
      error: (r.error as string | null) ?? null,
    })),
    failures: (failures ?? []).map((a) => ({
      id: a.id as string,
      courseId: a.course_id as string,
      courseCode: codeById.get(a.course_id as string) ?? null,
      title: a.title as string,
      kind: a.kind as string,
      reason: (a.parse_error as string | null) ?? null,
      ingestedAt: a.ingested_at as string,
    })),
    totals: {
      materials: sum("materials"),
      chunks: sum("chunks"),
      embedded: sum("embedded"),
      unembedded: sum("unembedded"),
      failed: sum("failed"),
      skipped: sum("skipped"),
    },
  };
}
