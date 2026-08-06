import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Current-term course ids, with an all-course fallback during legacy backfill. */
export async function currentCourseIds(
  admin: SupabaseClient,
  userId: string
): Promise<string[] | null> {
  const { data: term } = await admin
    .from("academic_terms")
    .select("id")
    .eq("user_id", userId)
    .eq("status", "current")
    .maybeSingle();
  if (!term) return null;

  const { data: courses, error } = await admin
    .from("courses")
    .select("id")
    .eq("user_id", userId)
    .eq("academic_term_id", term.id);
  if (error) throw new Error(`could not scope current term: ${error.message}`);
  return (courses ?? []).map((course) => course.id as string);
}

