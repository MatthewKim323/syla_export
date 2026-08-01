import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Change detection.
 *
 * Every sync diffs what Canvas says now against what we stored last time and
 * records the differences. This is what powers "what changed in Canvas" and,
 * later, the proactive layer. We write these rows from day one even before
 * anything reads them, because the history is only valuable if we have been
 * collecting it since before we needed it.
 */

/** 0 routine, 1 notable, 2 urgent. Drives what is worth interrupting a student for. */
const SIGNIFICANCE: Record<string, number> = {
  due_at: 2, // a moved deadline is the highest-value fact in a course
  lock_at: 2,
  rubric_json: 2, // grading criteria changed under an in-progress draft
  points_possible: 1,
  submission_types: 1,
  workflow_state: 1,
  grade: 1,
  score: 1,
  title: 1,
  description_html: 0, // reworded instructions are usually noise
};

/** Fields compared as instants rather than as text. */
const TIMESTAMP_FIELDS = new Set(["due_at", "lock_at", "unlock_at", "submitted_at", "posted_at"]);

export interface Change {
  entity_type: string;
  entity_id: string;
  field: string;
  old_value: string | null;
  new_value: string | null;
  significance: number;
}

const asText = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  if (typeof v === "string") return v;
  return JSON.stringify(v);
};

/**
 * Compare one record's tracked fields. Returns nothing when a field is
 * genuinely unchanged, so a re-sync of a static course writes no rows.
 */
export function diffRecord(
  entityType: string,
  entityId: string,
  before: Record<string, unknown> | null,
  after: Record<string, unknown>,
  fields: string[]
): Change[] {
  // A record we have never seen is not a change. Treating first sight as a
  // diff would bury every real update under the initial import.
  if (!before) return [];

  const changes: Change[] = [];
  for (const field of fields) {
    const oldValue = asText(before[field]);
    const newValue = asText(after[field]);
    if (oldValue === newValue) continue;

    // Postgres returns "2026-08-05 23:59:00+00" where Canvas sends
    // "2026-08-05T23:59:00Z". Same instant, different text. Comparing these as
    // strings would report a moved deadline on every single sync, which is
    // exactly the alert we most need students to trust.
    if (TIMESTAMP_FIELDS.has(field) && sameInstant(oldValue, newValue)) continue;

    changes.push({
      entity_type: entityType,
      entity_id: entityId,
      field,
      old_value: oldValue,
      new_value: newValue,
      significance: SIGNIFICANCE[field] ?? 0,
    });
  }
  return changes;
}

/** Timestamps arrive in varying precision; compare them as instants, not strings. */
export function sameInstant(a: string | null, b: string | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return new Date(a).getTime() === new Date(b).getTime();
}

export async function recordChanges(
  admin: SupabaseClient,
  userId: string,
  courseId: string,
  changes: Change[]
): Promise<number> {
  if (!changes.length) return 0;
  const { error } = await admin.from("changes").insert(
    changes.map((c) => ({ ...c, user_id: userId, course_id: courseId }))
  );
  // Throw rather than returning 0. An earlier version swallowed this and
  // reported "no changes detected" while every insert was failing on a type
  // mismatch, which is indistinguishable from a course that genuinely did not
  // change. Silence is the worst possible failure mode for this table.
  if (error) throw new Error(`changes: ${error.message}`);
  return changes.length;
}

/**
 * Strip HTML to plain text for chunking.
 *
 * Canvas bodies are instructor-authored HTML with inline styles and Canvas's
 * own wrappers. We only need the prose, and keeping tags would waste embedding
 * budget on markup that carries no academic meaning.
 */
export function htmlToText(html: string | null): string | null {
  if (!html) return null;
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text || null;
}
