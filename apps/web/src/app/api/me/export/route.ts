import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Everything Syla holds for this student, as one JSON file.
 *
 * Required by docs/PRODUCT.md §35, and cheap: the data is already normalised
 * and already scoped by RLS, so an export is a read with a Content-Disposition
 * header rather than a pipeline.
 *
 * Runs on the user-scoped client. That is not an optimisation, it is the
 * isolation: an export endpoint on the admin client would be one missing filter
 * away from handing a student somebody else's semester, which is the single
 * worst bug this product could ship.
 *
 * Chunk text and embeddings are deliberately excluded. The embeddings are a
 * derived artifact of no use outside Syla, and the chunk text is a second copy
 * of files the student can already download from Canvas. What is exported is
 * the part Syla created: the structure, the deadlines, the notes, and the
 * record of what was read.
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  const { data: account } = await supabase
    .from("users")
    .select(
      "id, email, institution, institution_unit_id, academic_calendar, academic_calendar_source, academic_calendar_confirmed_at, canvas_base_url, tier, created_at"
    )
    .eq("auth_user_id", user.id)
    .single();
  if (!account) return NextResponse.json({ error: "no_account" }, { status: 404 });

  const [courses, artifacts, assignments, announcements, notes, activity] = await Promise.all([
    supabase.from("courses").select("id, code, name, professor, term, canvas_url, brain_status, last_synced_at"),
    supabase.from("artifacts").select("id, course_id, kind, title, source_url, parse_status, page_count, byte_size, ingested_at"),
    supabase.from("assignments").select("id, course_id, title, due_at, points_possible, submitted_at, score, grade, html_url"),
    supabase.from("announcements").select("id, course_id, title, posted_at, author, html_url"),
    supabase.from("lecture_notes").select("id, course_id, artifact_id, status, model, doc, lecture_number, lecture_date, created_at"),
    supabase.from("assistant_activity").select("tool, query, course_scope, result_count, occurred_at").order("occurred_at", { ascending: false }).limit(1000),
  ]);

  const body = {
    exportedAt: new Date().toISOString(),
    // Stated in the file itself so a student opening it a year later knows what
    // they are looking at and, more importantly, what is missing from it.
    about:
      "Everything Syla holds for this account. Course files themselves are not included: " +
      "they belong to your institution and remain available in Canvas. Embeddings are " +
      "excluded because they are a derived index of no use outside Syla.",
    account,
    courses: courses.data ?? [],
    artifacts: artifacts.data ?? [],
    assignments: assignments.data ?? [],
    announcements: announcements.data ?? [],
    lectureNotes: notes.data ?? [],
    assistantActivity: activity.data ?? [],
  };

  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="syla-export-${stamp}.json"`,
      // An export is a snapshot of personal data. Caching it anywhere but the
      // student's own disk is a way to leak it later.
      "Cache-Control": "no-store, private",
    },
  });
}
