import "server-only";
import { createClient } from "@/lib/supabase/server";

/**
 * Per-class reads, one per tab.
 *
 * Split by tab rather than loaded as one object, because the course page used
 * to fetch two hundred artifacts and fifty assignments to render a summary that
 * showed neither in full. A tab that is not open should not cost a query.
 *
 * User-scoped client throughout, so RLS does the isolation.
 */

export interface CourseHeader {
  id: string;
  code: string | null;
  name: string;
  professor: string | null;
  term: string | null;
  canvasUrl: string | null;
  brainStatus: string;
  lastSyncedAt: string | null;
  materials: number;
  chunks: number;
  notesReady: number;
  slideDecks: number;
}

export async function getCourseHeader(courseId: string): Promise<CourseHeader | null> {
  const supabase = await createClient();

  const { data: course } = await supabase
    .from("courses")
    .select("id, code, name, professor, term, canvas_url, brain_status, last_synced_at")
    .eq("id", courseId)
    .maybeSingle();

  if (!course) return null;

  const [{ data: stats }, { data: noteStats }] = await Promise.all([
    supabase.from("course_stats").select("materials, chunks").eq("course_id", courseId).maybeSingle(),
    supabase
      .from("course_note_stats")
      .select("notes_ready, slide_decks")
      .eq("course_id", courseId)
      .maybeSingle(),
  ]);

  return {
    id: course.id as string,
    code: (course.code as string | null) ?? null,
    name: course.name as string,
    professor: (course.professor as string | null) ?? null,
    term: (course.term as string | null) ?? null,
    canvasUrl: (course.canvas_url as string | null) ?? null,
    brainStatus: course.brain_status as string,
    lastSyncedAt: (course.last_synced_at as string | null) ?? null,
    materials: Number(stats?.materials ?? 0),
    chunks: Number(stats?.chunks ?? 0),
    notesReady: Number(noteStats?.notes_ready ?? 0),
    slideDecks: Number(noteStats?.slide_decks ?? 0),
  };
}

export interface Material {
  id: string;
  title: string;
  kind: string;
  parseStatus: string;
  reason: string | null;
  sourceUrl: string | null;
  byteSize: number | null;
  pageCount: number | null;
  ingestedAt: string;
}

/**
 * Everything Syla holds for a class, including what it deliberately did not
 * index.
 *
 * Skipped files are returned rather than hidden. A student who uploaded a
 * dataset and cannot find it in this list concludes the sync is broken; seeing
 * it listed as skipped, with the reason, is the difference between a product
 * that made a decision and one that lost a file.
 */
export async function getMaterials(courseId: string): Promise<Material[]> {
  const supabase = await createClient();

  const { data } = await supabase
    .from("artifacts")
    .select("id, title, kind, parse_status, parse_error, source_url, byte_size, page_count, ingested_at")
    .eq("course_id", courseId)
    .order("ingested_at", { ascending: false })
    .limit(500);

  // No per-artifact chunk count here on purpose. Getting one honestly needs a
  // grouped view, and the alternative — fetching chunk rows and measuring the
  // array — is exactly the bug 0011_course_stats.sql was written to kill. The
  // list reports whether a file is indexed, which comes from parse_status and
  // is a claim we can keep.
  return (data ?? []).map((a) => ({
    id: a.id as string,
    title: a.title as string,
    kind: a.kind as string,
    parseStatus: a.parse_status as string,
    reason: (a.parse_error as string | null) ?? null,
    sourceUrl: (a.source_url as string | null) ?? null,
    byteSize: (a.byte_size as number | null) ?? null,
    pageCount: (a.page_count as number | null) ?? null,
    ingestedAt: a.ingested_at as string,
  }));
}

export interface Work {
  id: string;
  title: string;
  dueAt: string | null;
  pointsPossible: number | null;
  submittedAt: string | null;
  score: number | null;
  grade: string | null;
  submissionTypes: string | null;
  htmlUrl: string | null;
}

export interface WorkGroups {
  all: Work[];
  upcoming: Work[];
  missed: Work[];
  done: Work[];
  undated: Work[];
}

/**
 * Split work into the four states a student reacts to differently.
 *
 * Pure, and separate from the query, so "what counts as missed" is one rule
 * rather than a filter re-typed on every page that shows assignments. It also
 * keeps `Date.now()` out of a component body, where React treats it as an
 * impure read during render.
 */
export function groupWork(work: Work[], now: number): WorkGroups {
  const at = (w: Work) => (w.dueAt ? new Date(w.dueAt).getTime() : null);
  return {
    all: work,
    upcoming: work.filter((w) => !w.submittedAt && (at(w) ?? -Infinity) >= now),
    missed: work.filter((w) => !w.submittedAt && (at(w) ?? Infinity) < now),
    done: work.filter((w) => w.submittedAt),
    undated: work.filter((w) => !w.submittedAt && !w.dueAt),
  };
}

export async function getWork(courseId: string): Promise<Work[]> {
  const supabase = await createClient();

  const { data } = await supabase
    .from("assignments")
    .select("id, title, due_at, points_possible, submitted_at, score, grade, submission_types, html_url")
    .eq("course_id", courseId)
    .order("due_at", { ascending: true, nullsFirst: false })
    .limit(200);

  return (data ?? []).map((a) => ({
    id: a.id as string,
    title: a.title as string,
    dueAt: (a.due_at as string | null) ?? null,
    pointsPossible: (a.points_possible as number | null) ?? null,
    submittedAt: (a.submitted_at as string | null) ?? null,
    score: (a.score as number | null) ?? null,
    grade: (a.grade as string | null) ?? null,
    submissionTypes: (a.submission_types as string | null) ?? null,
    htmlUrl: (a.html_url as string | null) ?? null,
  }));
}

/** Work already split. The time read happens here rather than in a component. */
export async function getWorkGroups(courseId: string): Promise<WorkGroups> {
  return groupWork(await getWork(courseId), Date.now());
}

export interface Lecture {
  /** Note id when one has been written, otherwise null. */
  noteId: string | null;
  status: string | null;
  title: string;
  lectureNumber: number | null;
  lectureDate: string | null;
  /** The deck this was or would be written from. */
  artifactId: string;
  deckTitle: string;
  pageCount: number | null;
  sourceUrl: string | null;
}

/**
 * Every lecture deck for a class, with its note if one exists.
 *
 * Decks without notes are included rather than hidden. The gap between "slide
 * decks" and "notes ready" is the most useful number on this tab: it is exactly
 * what a student could still read, and a list showing only what already exists
 * makes a class with twenty unwritten lectures look like a class with three.
 */
export async function getLectures(courseId: string): Promise<Lecture[]> {
  const supabase = await createClient();

  const [{ data: decks }, { data: notes }] = await Promise.all([
    supabase
      .from("artifacts")
      .select("id, title, page_count, source_url, ingested_at")
      .eq("course_id", courseId)
      .eq("kind", "slides")
      .eq("parse_status", "parsed")
      .order("ingested_at", { ascending: false })
      .limit(200),
    supabase
      .from("lecture_notes")
      .select("id, artifact_id, doc, lecture_number, lecture_date, status")
      .eq("course_id", courseId)
      .neq("status", "failed"),
  ]);

  const noteByArtifact = new Map(
    (notes ?? []).map((n) => [n.artifact_id as string, n])
  );

  return (decks ?? []).map((d) => {
    const note = noteByArtifact.get(d.id as string);
    const docTitle = (note?.doc as { title?: string } | null)?.title;
    return {
      noteId: (note?.id as string | undefined) ?? null,
      status: (note?.status as string | undefined) ?? null,
      title: docTitle ?? (d.title as string),
      lectureNumber: (note?.lecture_number as number | null) ?? null,
      lectureDate: (note?.lecture_date as string | null) ?? null,
      artifactId: d.id as string,
      deckTitle: d.title as string,
      pageCount: (d.page_count as number | null) ?? null,
      sourceUrl: (d.source_url as string | null) ?? null,
    };
  });
}

export interface Announcement {
  id: string;
  title: string;
  postedAt: string | null;
  author: string | null;
  htmlUrl: string | null;
}

export async function getAnnouncements(courseId: string): Promise<Announcement[]> {
  const supabase = await createClient();

  const { data } = await supabase
    .from("announcements")
    .select("id, title, posted_at, author, html_url")
    .eq("course_id", courseId)
    .order("posted_at", { ascending: false })
    .limit(50);

  return (data ?? []).map((a) => ({
    id: a.id as string,
    title: a.title as string,
    postedAt: (a.posted_at as string | null) ?? null,
    author: (a.author as string | null) ?? null,
    htmlUrl: (a.html_url as string | null) ?? null,
  }));
}
