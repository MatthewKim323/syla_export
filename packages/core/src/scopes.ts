/**
 * What a connected agent is allowed to see.
 *
 * There was one scope, called `read`, and it meant everything: deadlines, every
 * announcement, the full text of every document a student had ever synced. That
 * is a reasonable grant to hand ChatGPT, which the student is already talking
 * to. It is the wrong grant to hand a script somebody found on GitHub.
 *
 * The split is drawn along what a student would actually hesitate about rather
 * than along the shape of the database. Nobody worries about handing over a due
 * date. Plenty of people would think twice before handing over every page of
 * every lecture they have ever attended, and a scope system that cannot express
 * that difference is decoration.
 */

export const SCOPES = [
  /**
   * Courses, deadlines, announcements, grades, workload.
   *
   * The facts about a term. This is what a scheduling agent, a planner, or a
   * "what do I have due" bot needs, and it is the least sensitive thing here:
   * the student already knows their own deadlines, and so does every classmate.
   */
  "academic:read",
  /**
   * Searching course material, and the passages that come back.
   *
   * Meaningfully more than `academic:read`, because a passage is somebody's
   * actual teaching material rather than a date, and separate from `files:read`
   * because a snippet in a search result is not the same as handing over the
   * document it came from.
   */
  "materials:read",
  /**
   * The full text of a specific document.
   *
   * The most sensitive grant. A lecture deck is the professor's work and a
   * graded exam is the student's, and an agent with this can read every one of
   * them end to end. Separated deliberately so an agent that only needs to know
   * what is due never asks for it.
   */
  "files:read",
  /**
   * The change feed, including the polling cursor.
   *
   * Its own scope because it is the one an automation genuinely needs and a
   * conversational assistant mostly does not. An agent that watches for new
   * assignments can be granted this and nothing else.
   */
  "changes:read",
] as const;

export type Scope = (typeof SCOPES)[number];

/**
 * The grant every existing OAuth connection already holds.
 *
 * `read` predates this file and is stored on live tokens belonging to real
 * students. Re-interpreting it as "everything" rather than migrating those rows
 * means no connection breaks: a student who linked ChatGPT last week keeps
 * exactly the access they approved, and nothing has to be re-authorised.
 */
export const LEGACY_SCOPE = "read";

/** Everything, which is what the consent screen offers a conversational assistant. */
export const ALL_SCOPES: readonly Scope[] = SCOPES;

/**
 * Expand a stored scope string into the set it actually grants.
 *
 * Space-separated, per RFC 6749. Unknown entries are dropped rather than
 * rejected: a token minted by a future version of Syla and read by an older
 * deployment should lose the scope it does not understand, not fail entirely.
 */
export function parseScopes(raw: string | null | undefined): Set<Scope> {
  if (!raw) return new Set();
  const parts = raw.trim().split(/\s+/).filter(Boolean);
  if (parts.includes(LEGACY_SCOPE)) return new Set(ALL_SCOPES);

  const granted = new Set<Scope>();
  for (const part of parts) {
    if ((SCOPES as readonly string[]).includes(part)) granted.add(part as Scope);
  }
  return granted;
}

export function serializeScopes(scopes: readonly Scope[]): string {
  // Deduplicated and ordered, so the same grant always produces the same string
  // and two identical tokens do not look different in an audit log.
  const unique = [...new Set(scopes)];
  return SCOPES.filter((s) => unique.includes(s)).join(" ");
}

/**
 * Which scope a tool requires.
 *
 * Declared here rather than on each tool so the whole authorisation surface can
 * be read in one place. A tool missing from this map is denied by default: the
 * failure mode for forgetting to classify a new tool must be that it stops
 * working, never that it is silently public.
 */
export const TOOL_SCOPES: Record<string, Scope> = {
  // ChatGPT's required pair.
  search: "materials:read",
  fetch: "files:read",

  // Seeing the page is reading the document.
  view_page: "files:read",

  list_courses: "academic:read",
  get_course_overview: "academic:read",
  get_upcoming_assignments: "academic:read",
  get_assignment: "academic:read",
  get_recent_announcements: "academic:read",
  get_active_work: "academic:read",
  analyze_workload: "academic:read",
  recall_study_context: "academic:read",

  search_course_materials: "materials:read",

  whats_changed: "changes:read",
  changes_since: "changes:read",
};

/** Whether a granted set may call a tool. Unknown tools are refused. */
export function toolAllowed(tool: string, granted: Set<Scope>): boolean {
  const required = TOOL_SCOPES[tool];
  if (!required) return false;
  return granted.has(required);
}

/** Human labels for the consent screen and the dashboard. */
export const SCOPE_LABELS: Record<Scope, { title: string; detail: string }> = {
  "academic:read": {
    title: "Courses and deadlines",
    detail: "Class names, assignments, due dates, grades, announcements, workload.",
  },
  "materials:read": {
    title: "Search course material",
    detail: "Find passages in your lectures and readings, and read the excerpts that match.",
  },
  "files:read": {
    title: "Read whole documents",
    detail: "Open the full text of a lecture, reading, or assignment brief.",
  },
  "changes:read": {
    title: "Watch for changes",
    detail: "See what was assigned, moved, or posted since the agent last checked.",
  },
};
