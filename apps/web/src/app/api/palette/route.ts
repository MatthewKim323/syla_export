import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Title search across everything a student can navigate to.
 *
 * Deliberately not semantic search. That lives in the assistant and costs an
 * embedding; this answers "where is the regularization lecture" from a
 * keystroke, over titles the student already knows the shape of.
 *
 * Runs on the user-scoped client, so RLS is the isolation and there is no
 * user_id in the query string to tamper with.
 *
 * The rail already holds every course and lecture on the client, so those are
 * matched there. This route exists for the two collections that are too large
 * to ship: a term of Canvas files and every assignment across every class.
 */

export interface PaletteHit {
  id: string;
  kind: "material" | "work";
  title: string;
  courseId: string;
  courseCode: string | null;
  href: string;
  /** Opens Canvas rather than a Syla route, where that is the real destination. */
  external?: string | null;
}

export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim();
  // Two characters matches most of the corpus and is not a search. The client
  // does not call below three either; this is the server refusing to be the
  // one that makes a pointless query expensive.
  if (q.length < 3) return NextResponse.json({ hits: [] });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  // Escaped before interpolation. % and _ are wildcards in ILIKE, and a comma
  // terminates a PostgREST filter list, which is the same class of bug the
  // audit found in resolveCourses.
  const safe = q.replace(/[%_,()]/g, " ").trim();
  if (!safe) return NextResponse.json({ hits: [] });

  const [{ data: courses }, { data: materials }, { data: work }] = await Promise.all([
    supabase.from("courses").select("id, code, name"),
    supabase
      .from("artifacts")
      .select("id, course_id, title, source_url")
      .ilike("title", `%${safe}%`)
      .eq("parse_status", "parsed")
      .limit(8),
    supabase
      .from("assignments")
      .select("id, course_id, title, html_url")
      .ilike("title", `%${safe}%`)
      .limit(8),
  ]);

  const codeById = new Map(
    (courses ?? []).map((c) => [c.id as string, (c.code as string | null) ?? (c.name as string)])
  );

  const hits: PaletteHit[] = [
    ...(materials ?? []).map((m) => ({
      id: m.id as string,
      kind: "material" as const,
      title: m.title as string,
      courseId: m.course_id as string,
      courseCode: codeById.get(m.course_id as string) ?? null,
      href: `/courses/${m.course_id}/materials`,
      external: (m.source_url as string | null) ?? null,
    })),
    ...(work ?? []).map((w) => ({
      id: w.id as string,
      kind: "work" as const,
      title: w.title as string,
      courseId: w.course_id as string,
      courseCode: codeById.get(w.course_id as string) ?? null,
      href: `/courses/${w.course_id}/work`,
      external: (w.html_url as string | null) ?? null,
    })),
  ];

  return NextResponse.json({ hits });
}
