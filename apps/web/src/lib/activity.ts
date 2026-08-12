import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * What each assistant asked for, recorded for the student to inspect.
 *
 * This is the control that Phase 7 rests on. Per-tool permission toggles were
 * deliberately deferred (docs/OVERHAUL.md §0.1) on the grounds that showing
 * what actually happened beats pre-authorising categories: a switchboard is a
 * promise about the future, and this is evidence about the past.
 *
 * Two rules.
 *
 * **Writing must never fail a request.** A student whose assistant errors
 * because an audit insert timed out has been failed twice. The write is
 * fire-and-forget for the same reason `recordUsage` is.
 *
 * **The log records shape, not contents.** The query is stored so a student can
 * recognise what was asked. The passages that came back are not: copying course
 * material into a second table doubles the blast radius of a leak in order to
 * tell somebody something they can already see by opening the class.
 */

export interface ActivityRecord {
  userId: string;
  clientId: string | null;
  /**
   * The agent token behind this call, when there is one.
   *
   * Without it every one of a student's own scripts collapses into the same
   * anonymous "An assistant" row as ChatGPT, and an audit trail that cannot
   * distinguish two connections is not one.
   */
  agentTokenId?: string | null;
  tool: string;
  query?: string | null;
  courseScope?: string | null;
  resultCount?: number | null;
  latencyMs?: number | null;
}

export function recordActivity(record: ActivityRecord): void {
  // Not awaited by design. Every call site is on a path a student is waiting
  // on, and an audit row is worth nothing if it costs them latency.
  void (async () => {
    try {
      await createAdminClient()
        .from("assistant_activity")
        .insert({
          user_id: record.userId,
          client_id: record.clientId,
          agent_token_id: record.agentTokenId ?? null,
          tool: record.tool,
          // Trimmed rather than stored unbounded. A model can send a very long
          // query and this table is read by a human.
          query: record.query ? record.query.slice(0, 500) : null,
          course_scope: record.courseScope ?? null,
          result_count: record.resultCount ?? null,
          latency_ms: record.latencyMs ?? null,
        });
    } catch {
      // Swallowed on purpose. See above.
    }
  })();
}

export interface ActivityRow {
  id: string;
  tool: string;
  query: string | null;
  courseScope: string | null;
  resultCount: number | null;
  latencyMs: number | null;
  occurredAt: string;
  /** The assistant's own name where we know it, "An assistant" where we do not. */
  assistant: string;
}

/**
 * Recent activity, newest first.
 *
 * Read through the user-scoped client so RLS does the isolation, which matters
 * more here than anywhere else in the product: this table is a record of what
 * was disclosed, and a leak in the audit log would be its own headline.
 */
export async function loadActivity(limit = 100): Promise<ActivityRow[]> {
  const supabase = await createClient();

  const { data } = await supabase
    .from("assistant_activity")
    .select("id, client_id, tool, query, course_scope, result_count, latency_ms, occurred_at")
    .order("occurred_at", { ascending: false })
    .limit(limit);

  if (!data?.length) return [];

  // Resolved in one query rather than a join, because the same handful of
  // clients repeats across every row.
  const clientIds = [...new Set(data.map((r) => r.client_id).filter(Boolean))] as string[];
  const names = new Map<string, string>();

  if (clientIds.length) {
    const { data: clients } = await supabase
      .from("oauth_clients")
      .select("client_id, client_name")
      .in("client_id", clientIds);
    for (const c of clients ?? []) {
      if (c.client_name) names.set(c.client_id as string, c.client_name as string);
    }
  }

  return data.map((r) => ({
    id: r.id as string,
    tool: r.tool as string,
    query: (r.query as string | null) ?? null,
    courseScope: (r.course_scope as string | null) ?? null,
    resultCount: (r.result_count as number | null) ?? null,
    latencyMs: (r.latency_ms as number | null) ?? null,
    occurredAt: r.occurred_at as string,
    assistant: r.client_id ? (names.get(r.client_id as string) ?? "An assistant") : "An assistant",
  }));
}

/**
 * What each tool means, in a sentence a student can act on.
 *
 * The tool name is an implementation detail and `get_upcoming_assignments`
 * tells a student nothing about what left their account. This is the same
 * discipline as the status vocabulary: name the thing once, in words.
 */
export const TOOL_MEANING: Record<string, string> = {
  list_courses: "Listed your classes",
  get_course_overview: "Read a class summary",
  search_course_materials: "Searched your course material",
  get_upcoming_assignments: "Read your deadlines",
  get_recent_announcements: "Read recent announcements",
  whats_changed: "Checked what changed",
  get_active_work: "Read your open work",
  analyze_workload: "Analysed your workload",
  search: "Searched your course material",
  fetch: "Opened a specific source",
};

export function describeTool(tool: string): string {
  return TOOL_MEANING[tool] ?? tool.replace(/_/g, " ");
}
