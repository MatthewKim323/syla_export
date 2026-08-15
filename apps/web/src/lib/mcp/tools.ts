import "server-only";
import { decodeCursor, encodeCursor, limitsFor, type Tier } from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadChangeDigest } from "@/lib/changes";
import { loadWorkload } from "@/lib/workload";
import { loadStudyProfile, recordStudySignalAsync } from "@/lib/study";
import { recordRetrievalAsync } from "@/lib/capture";
import { currentCourseIds } from "@/lib/academic";

/** Canvas wraps instructions in editor markup; only the prose is useful here. */
function htmlToPlainText(html: string | null): string | null {
  if (!html) return null;
  return html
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
    .trim() || null;
}
import { retrieve, PASSAGE_FLOOR } from "@/lib/retrieval";

/**
 * The course code off a row that embedded it.
 *
 * PostgREST types an embedded to-one relation as an array, and the shape it
 * actually returns depends on the query, so every call site that reads
 * `row.courses` has to handle both. That unwrapping was inlined three times in
 * this file already; this is the same logic with one place to be wrong.
 */
const codeOf = (row: { courses?: unknown }): string | null => {
  const c = row.courses as unknown;
  return (
    (Array.isArray(c)
      ? (c[0] as { code?: string } | undefined)?.code
      : (c as { code?: string } | null)?.code) ?? null
  );
};

/**
 * Syla's tool surface.
 *
 * The tool boundary is where the structured-versus-semantic rule is actually
 * enforced. A classifier can be wrong; a tool that only reads the assignments
 * table cannot invent a due date no matter what any model decides to call.
 * That is why deadlines and material search are separate tools rather than one
 * clever `ask` tool, and it is the single most important design decision here.
 *
 * Descriptions are part of the product, not documentation. They are the only
 * instructions the model reads before choosing, so they actively steer away
 * from the wrong tool.
 */

export interface ToolContext {
  userId: string;
  /**
   * The account's live entitlement.
   *
   * Read per request rather than baked into the grant, matching every other
   * entitlement check in the product, so an upgrade takes effect on the next
   * question instead of the next reconnection.
   */
  tier: Tier;
}

/**
 * Reasoning across every course at once is the free-to-paid line.
 *
 * `crossCourseIntelligence` has existed in `plans.ts` since the beginning, the
 * pricing page presents it as the thing Pro buys, and nothing anywhere checked
 * it. The free tier's one-course cap limited the blast radius by accident,
 * which is not the same as the entitlement being enforced, and it stops being
 * true the moment that cap moves.
 *
 * Refused rather than silently narrowed to one course. An assistant that
 * quietly answers "how busy am I" about a single class has given a confidently
 * wrong answer about the student's week, and a wrong workload answer is the
 * same category of failure as a wrong deadline.
 */
const CROSS_COURSE_REFUSAL =
  "This question looks across every course at once, which is part of Syla Pro. " +
  "The student can still ask about one class by naming it. Tell them that " +
  "plainly rather than guessing at an answer from a single course.";

/**
 * Whether this particular question is one the account may not ask.
 *
 * Three conditions, and the third is the one that keeps this honest.
 *
 * The question has to actually be unscoped: naming a course is a single-course
 * question and stays free forever. The tier has to lack the entitlement. And
 * the account has to hold more than one current course, because otherwise
 * "across all courses" is one course and refusing it would be charging for
 * arithmetic Syla is not doing.
 *
 * That third condition is not a nicety. The free tier caps at one active
 * course, so without it every free student would be refused a question that
 * involves no cross-course reasoning at all. The account this actually exists
 * for is the one that was Pro with twelve classes and downgraded: courses are
 * paused rather than deleted, so it still holds all twelve, and it is the only
 * shape where the entitlement means anything.
 */
export function crossCourseRefusal(
  tier: Tier,
  scope: { ids: string[] | null; label: string }
): string | null {
  if (limitsFor(tier).crossCourseIntelligence) return null;
  if (scope.label !== "all current courses") return null;
  if ((scope.ids?.length ?? 0) <= 1) return null;
  return CROSS_COURSE_REFUSAL;
}

export interface ToolDefinition {
  name: string;
  /** Human-readable label. ChatGPT surfaces this in its tool picker. */
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: Record<string, unknown>, ctx: ToolContext) => Promise<unknown>;
}

/** Resolve a human course reference ("ECON 101") to ids. Scope is a filter, never a hint. */
/**
 * Turn a course argument into ids to filter on.
 *
 * `useActiveCourse` decides whether an unnamed course falls back to whatever
 * the student selected in the Syla panel, and it is deliberately off by
 * default.
 *
 * Material questions should follow the panel: "explain question 3" means the
 * class they said they were working in. Deadlines and workload must not.
 * "What is due this week" means everything, and answering it from one course
 * hides a deadline in another, which is the single failure that loses a student
 * permanently. An audit assertion caught this the day it shipped: a stale
 * active course made a real assignment invisible.
 */
async function resolveCourses(
  userId: string,
  course: unknown,
  { useActiveCourse = false }: { useActiveCourse?: boolean } = {}
): Promise<{
  ids: string[] | null;
  label: string;
  notFound?: boolean;
  /** True only when the scope came from the panel rather than from the question. */
  fromPanel?: boolean;
}> {
  const asked = typeof course === "string" ? course.trim() : "";
  const admin = createAdminClient();

  // "all" means every current course. Archived context only enters when the
  // student explicitly names an earlier course.
  if (asked.toLowerCase() === "all") {
    return { ids: await currentCourseIds(admin, userId), label: "all current courses" };
  }

  // No course named. Fall back to whichever one the student has selected in the
  // Syla panel, so switching course there actually scopes the answer instead of
  // decorating the page. This is the whole reason the setting exists: the
  // assistant usually cannot tell which class "explain question 3" is about,
  // and the student always can.
  if (!asked) {
    if (!useActiveCourse) {
      return { ids: await currentCourseIds(admin, userId), label: "all current courses" };
    }
    const { data: user } = await admin
      .from("users")
      .select("active_course_id, courses:active_course_id(code, name)")
      .eq("id", userId)
      .maybeSingle();


    const activeId = user?.active_course_id as string | null | undefined;
    if (!activeId) {
      return { ids: await currentCourseIds(admin, userId), label: "all current courses" };
    }

    const c = user?.courses as unknown;
    const code =
      (Array.isArray(c)
        ? (c[0] as { code?: string; name?: string })?.code ?? (c[0] as { name?: string })?.name
        : (c as { code?: string; name?: string } | null)?.code ??
          (c as { name?: string } | null)?.name) ?? "your selected course";

    // `fromPanel` matters downstream: a scope the student chose in the panel is
    // a standing preference they may have forgotten about, while a course named
    // in the question is a deliberate instruction for that question. Answering
    // badly is forgivable in the second case and misleading in the first.
    return { ids: [activeId], label: code, fromPanel: true };
  }

  // PostgREST `or()` takes a filter expression as a string, so anything
  // interpolated into it is parsed as syntax. user_id is applied separately and
  // ANDed, so this was never a data-leak path, but unescaped input still breaks
  // the filter: a real course called "MATH 3A, Section 2" would fail to
  // resolve, and `*` is a PostgREST wildcard alias that quietly matched every
  // course the student has.
  const safe = asked
    .replace(/[,()]/g, " ")
    .replace(/[*%_\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);

  if (!safe) return { ids: [], label: asked, notFound: true };

  const { data } = await admin
    .from("courses")
    .select("id, code, name")
    .eq("user_id", userId)
    .or(`code.ilike.%${safe}%,name.ilike.%${safe}%`);

  if (!data?.length) return { ids: [], label: asked, notFound: true };
  return { ids: data.map((c) => c.id), label: data.map((c) => c.code ?? c.name).join(", ") };
}

const COURSE_ARG = {
  type: "string",
  description:
    "Course code or name, for example 'ECON 101'. Omit or pass 'all' for every current-term course. Name an earlier course explicitly to use archived context.",
};


export const TOOLS: ToolDefinition[] = [
  {
    name: "list_courses",
    title: "List connected courses",
    description:
      "List the student's connected courses with their codes, professors, and how much material Syla has indexed for each. Call this first when you do not know which course the student means, rather than guessing.",
    inputSchema: { type: "object", properties: {} },
    async handler(_args, { userId }) {
      const admin = createAdminClient();
      const currentIds = await currentCourseIds(admin, userId);
      let query = admin
        .from("courses")
        .select("id, code, name, professor, term, brain_status, last_synced_at")
        .eq("user_id", userId)
        .order("code");
      if (currentIds?.length) query = query.in("id", currentIds);
      const { data } = await query;

      const courses = await Promise.all(
        (data ?? []).map(async (c) => {
          const [{ count: materials }, { count: assignments }] = await Promise.all([
            admin
              .from("artifacts")
              .select("id", { count: "exact", head: true })
              .eq("course_id", c.id)
              .eq("parse_status", "parsed"),
            admin.from("assignments").select("id", { count: "exact", head: true }).eq("course_id", c.id),
          ]);
          return {
            code: c.code,
            name: c.name,
            professor: c.professor,
            term: c.term,
            materialsIndexed: materials ?? 0,
            assignments: assignments ?? 0,
            lastSyncedAt: c.last_synced_at,
          };
        })
      );

      return { courses };
    },
  },

  {
    name: "get_upcoming_assignments",
    title: "Get assignments and due dates",
    description:
      "Get assignments and their due dates from the student's real Canvas data. ALWAYS use this for any question about deadlines, what is due, or what is coming up. Never answer a due-date question from search_course_materials: due dates live in structured records here, and a date inferred from lecture slides will be wrong.",
    inputSchema: {
      type: "object",
      properties: {
        course: COURSE_ARG,
        days_ahead: {
          type: "number",
          description: "How many days forward to look. Defaults to 21.",
        },
        include_past_due: {
          type: "boolean",
          description: "Include overdue work that was never submitted. Defaults to false.",
        },
      },
    },
    async handler(args, { userId, tier }) {
      const scope = await resolveCourses(userId, args.course);
      const { ids, label, notFound } = scope;
      if (notFound) return { error: `No connected course matches "${args.course}".`, assignments: [] };

      const gated = crossCourseRefusal(tier, scope);
      if (gated) return { error: gated, assignments: [] };

      const days = typeof args.days_ahead === "number" ? args.days_ahead : 21;
      const horizon = new Date(Date.now() + days * 86_400_000).toISOString();

      const admin = createAdminClient();
      let q = admin
        .from("assignments")
        .select("title, due_at, points_possible, submission_types, html_url, submitted_at, grade, courses(code)")
        .eq("user_id", userId)
        .not("due_at", "is", null)
        .lte("due_at", horizon)
        .order("due_at");

      // include_past_due means all past work, not a rolling window. An earlier
      // version floored it at thirty days, which returned nothing at all for a
      // term that had already ended and made "what did I miss this quarter"
      // unanswerable.
      if (!args.include_past_due) q = q.gte("due_at", new Date().toISOString());
      if (ids?.length) q = q.in("course_id", ids);

      const { data } = await q;

      // When nothing matches, say what the data actually looks like. Silence
      // invites the model to fill the gap; "the most recent deadline was in
      // June" lets it tell the student the term is simply over.
      let note: string | null = null;
      if (!data?.length) {
        let probe = admin
          .from("assignments")
          .select("title, due_at")
          .eq("user_id", userId)
          .not("due_at", "is", null)
          .order("due_at", { ascending: false })
          .limit(1);
        if (ids?.length) probe = probe.in("course_id", ids);
        const { data: last } = await probe;
        note = last?.length
          ? `No assignments due in this window. The most recent deadline on record is "${last[0]!.title}" on ${String(last[0]!.due_at).slice(0, 10)}, so this term may already be over.`
          : "Syla has no assignments with due dates for this scope yet.";
      }

      return {
        scope: label,
        window: `${days} days`,
        note,
        assignments: (data ?? []).map((a) => {
          const c = a.courses as unknown;
          const code = Array.isArray(c)
            ? (c[0] as { code?: string })?.code
            : (c as { code?: string } | null)?.code;
          return {
            course: code ?? null,
            title: a.title,
            dueAt: a.due_at,
            points: a.points_possible,
            submitted: Boolean(a.submitted_at),
            grade: a.grade,
            url: a.html_url,
          };
        }),
      };
    },
  },

  {
    name: "search_course_materials",
    title: "Search course material",
    description:
      "Search the student's actual lecture slides, readings, announcements, and course pages. Use this for conceptual questions, explanations, and 'where did the professor cover X'. Every passage comes back with a citation naming the file and page, so quote the page number in your answer. Do NOT use this for due dates or grades.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "What to look for, phrased as the student would ask it.",
        },
        course: COURSE_ARG,
        limit: { type: "number", description: "Maximum passages to return. Defaults to 8." },
      },
      required: ["query"],
    },
    async handler(args, { userId }) {
      const { ids, label, notFound, fromPanel } = await resolveCourses(userId, args.course, {
        useActiveCourse: true,
      });
      if (notFound) return { error: `No connected course matches "${args.course}".`, passages: [] };

      const query = String(args.query ?? "");
      const result = await retrieve({
        userId,
        query,
        courseIds: ids,
        limit: Math.min(typeof args.limit === "number" ? args.limit : 8, 20),
      });

      /**
       * The selected class had no real answer. Check whether another one does.
       *
       * Scoping material search to the panel is right: "explain question 3"
       * means the class they said they were working in. But when that class
       * turns out to hold nothing relevant, the honest outcome is not the least
       * bad passage in it. A student with STAT selected who asks an ECON
       * question gets a regression textbook quoted at them, which reads as Syla
       * being confidently wrong rather than as a scope they forgot they set.
       *
       * Only runs when the scope came from the panel rather than the question,
       * and only when the result was weak, so the extra search is rare. If
       * another course answers materially better, the model is told to say so
       * instead of quoting the weak passage.
       */
      let elsewhere: { course: string; artifact: string } | null = null;
      const weak = (result.debug.topCosine ?? 0) < PASSAGE_FLOOR;
      if (fromPanel && weak) {
        try {
          const wider = await retrieve({
            userId,
            query,
            courseIds: await currentCourseIds(createAdminClient(), userId),
            limit: 3,
          });
          const best = wider.passages[0];
          // A margin, not merely "better". Two weak scores either side of the
          // floor is not evidence the student is in the wrong class.
          if (best && (wider.debug.topCosine ?? 0) >= (result.debug.topCosine ?? 0) + 0.15) {
            elsewhere = { course: best.citation.course, artifact: best.citation.artifact };
          }
        } catch {
          // A hint is not worth failing the answer for.
        }
      }

      recordStudySignalAsync({
        userId,
        // Only attributed to a course when the search was scoped to exactly
        // one. A question asked across four classes belongs to none of them.
        courseId: ids?.length === 1 ? ids[0] : null,
        query,
        embedding: result.queryEmbedding,
        tool: "search_course_materials",
        resultCount: result.passages.length,
        topScore: result.debug.topCosine ?? null,
      });

      recordRetrievalAsync({
        userId,
        query,
        courseIds: ids,
        passages: result.passages,
        debug: result.debug,
      });

      return {
        scope: label,
        ...(elsewhere
          ? {
              wrongCourse:
                `Nothing in ${label} really covers this, but ${elsewhere.course} does ` +
                `(${elsewhere.artifact}). The student has ${label} selected in the Syla panel. ` +
                `Tell them the material is in ${elsewhere.course} rather than answering from ` +
                `${label}, and offer to switch.`,
            }
          : {}),
        passages: result.passages,
        // Tells the model what Syla actually holds, so it can say "your ECON
        // brain has no exam study guide" instead of inventing one.
        coverage: result.coverage,
      };
    },
  },

  {
    name: "get_recent_announcements",
    title: "Get recent announcements",
    description:
      "Get what the professor has announced recently, newest first. Use this for 'what changed', 'did I miss anything', or when a student mentions hearing about a change. Announcements frequently override the syllabus and are the most time-sensitive source in a course.",
    inputSchema: {
      type: "object",
      properties: {
        course: COURSE_ARG,
        limit: { type: "number", description: "How many to return. Defaults to 10." },
      },
    },
    async handler(args, { userId }) {
      const { ids, label, notFound } = await resolveCourses(userId, args.course);
      if (notFound) return { error: `No connected course matches "${args.course}".`, announcements: [] };

      const admin = createAdminClient();
      let q = admin
        .from("announcements")
        .select("title, body_html, author, posted_at, html_url, courses(code)")
        .eq("user_id", userId)
        .order("posted_at", { ascending: false })
        .limit(Math.min(typeof args.limit === "number" ? args.limit : 10, 25));
      if (ids?.length) q = q.in("course_id", ids);

      const { data } = await q;
      const strip = (html: string | null) =>
        html
          ? html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim()
          : null;

      return {
        scope: label,
        announcements: (data ?? []).map((a) => {
          const c = a.courses as unknown;
          const code = Array.isArray(c)
            ? (c[0] as { code?: string })?.code
            : (c as { code?: string } | null)?.code;
          return {
            course: code ?? null,
            title: a.title,
            body: strip(a.body_html)?.slice(0, 1500) ?? null,
            author: a.author,
            postedAt: a.posted_at,
            url: a.html_url,
          };
        }),
      };
    },
  },


  {
    name: "whats_changed",
    title: "What changed in my classes",
    description:
      "Get what has changed across the student's courses recently, ranked by how much it should affect what they do next. Covers moved deadlines, new assignments, new announcements, newly posted slides, grades appearing, and rubric edits. Use this for 'what did I miss', 'what changed this week', 'anything new', or at the start of a session to orient. Prefer this over get_recent_announcements when the student asks broadly about changes, because announcements are only one of the things that change.",
    inputSchema: {
      type: "object",
      properties: {
        course: COURSE_ARG,
        days_back: {
          type: "number",
          description: "How far back to look. Defaults to 7. Use 1 for 'since yesterday', 30 for 'this month'.",
        },
      },
    },
    async handler(args, { userId, tier }) {
      const scope = await resolveCourses(userId, args.course);
      const { ids, label, notFound } = scope;
      if (notFound) return { error: `No connected course matches "${args.course}".`, events: [] };

      const gated = crossCourseRefusal(tier, scope);
      if (gated) return { error: gated, events: [] };

      const days = Math.min(
        Math.max(typeof args.days_back === "number" ? args.days_back : 7, 1),
        90
      );

      const digest = await loadChangeDigest({ userId, days, courseIds: ids });

      // An empty result is an answer, not a failure. Saying "nothing changed"
      // is only useful if the model can tell that apart from "Syla has not
      // looked", so the window and the raw count are both reported.
      return {
        scope: label,
        windowDays: days,
        headline: digest.headline,
        courses: digest.courses.map((c) => ({
          course: c.courseCode,
          events: c.events.map((e) => ({
            headline: e.headline,
            detail: e.detail,
            kind: e.kind,
            item: e.entityTitle,
            dueAt: e.dueAt,
            detectedAt: e.detectedAt,
            url: e.htmlUrl,
            // Surfaced so the model can lead with what matters rather than
            // reading the list back in order.
            importance: e.salience,
          })),
        })),
        // Honest accounting: a student who sees three items should be able to
        // learn that eleven minor edits were deliberately not shown.
        minorEditsNotShown: digest.suppressed,
        rowsExamined: digest.totalRows,
      };
    },
  },

  {
    name: "get_active_work",
    title: "What the student is working on",
    description:
      "Get the class and assignment the student has selected in the Syla panel, with that assignment's instructions, due date, points, and submission status. Call this at the start of a session, or whenever they say 'this assignment', 'the problem set', or 'help me with this' without naming it. They told Syla what they are working on; this is how you find out what that is instead of asking them to repeat it.",
    inputSchema: { type: "object", properties: {} },
    async handler(_args, { userId }) {
      const admin = createAdminClient();
      const { data: user } = await admin
        .from("users")
        .select("active_course_id, active_assignment_id")
        .eq("id", userId)
        .maybeSingle();

      if (!user?.active_assignment_id && !user?.active_course_id) {
        return {
          activeCourse: null,
          activeAssignment: null,
          note: "The student has not selected a class or assignment, so answer across all their courses.",
        };
      }

      const [{ data: course }, { data: assignment }] = await Promise.all([
        user.active_course_id
          ? admin
              .from("courses")
              .select("code, name, professor, term")
              .eq("id", user.active_course_id)
              .eq("user_id", userId)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        user.active_assignment_id
          ? admin
              .from("assignments")
              .select("title, description_html, due_at, points_possible, submitted_at, score, grade, html_url")
              .eq("id", user.active_assignment_id)
              .eq("user_id", userId)
              .maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      return {
        activeCourse: course ? { code: course.code, name: course.name, professor: course.professor } : null,
        activeAssignment: assignment
          ? {
              title: assignment.title,
              // Stripped: the instructions are the point, and Canvas wraps them
              // in editor markup that would eat the context window.
              instructions: htmlToPlainText(assignment.description_html)?.slice(0, 4000) ?? null,
              dueAt: assignment.due_at,
              pointsPossible: assignment.points_possible,
              submitted: Boolean(assignment.submitted_at),
              score: assignment.score,
              grade: assignment.grade,
              url: assignment.html_url,
            }
          : null,
        note: assignment
          ? "Center the answer on this assignment. Its instructions are above; do not ask the student to paste them."
          : "A class is selected but no specific assignment.",
      };
    },
  },

  {
    name: "analyze_workload",
    title: "Analyse workload across all courses",
    description:
      "Look at every course at once and find where the pressure is: deadlines from different courses landing in the same few days, which weeks are heavier than this student's normal, when the next free stretch is, and what is due next. Use this for 'how busy am I', 'what week is going to be bad', 'when should I start this', 'do I have anything clashing', or when planning study time. This is the one question a single course page can never answer, because a collision between two courses is invisible from inside either one.",
    inputSchema: {
      type: "object",
      properties: {
        course: {
          ...COURSE_ARG,
          description:
            "Optional. Leave empty, which is almost always right: the point of this tool is seeing every course together.",
        },
      },
    },
    async handler(args, { userId, tier }) {
      const scope = await resolveCourses(userId, args.course);
      const { ids, label, notFound } = scope;
      if (notFound) return { error: `No connected course matches "${args.course}".` };

      const gated = crossCourseRefusal(tier, scope);
      if (gated) return { error: gated };

      const analysis = await loadWorkload({ userId, courseIds: ids });

      return {
        scope: label,
        headline: analysis.headline,
        openItems: analysis.openItems,
        nextDeadline: analysis.nextDeadline
          ? {
              course: analysis.nextDeadline.courseCode,
              title: analysis.nextDeadline.title,
              dueAt: analysis.nextDeadline.dueAt,
              url: analysis.nextDeadline.htmlUrl,
            }
          : null,
        // The headline finding. Each one spans at least two courses by
        // construction, since a single course stacking its own work is ordinary.
        collisions: analysis.collisions.map((c) => ({
          summary: c.headline,
          severity: c.severity,
          from: c.start,
          to: c.end,
          courses: c.courses,
          items: c.items.map((i) => ({
            course: i.courseCode,
            title: i.title,
            dueAt: i.dueAt,
            shareOfCourseGrade: Number(i.weight.toFixed(3)),
          })),
        })),
        // Where to put work that has not been started yet.
        quietWindows: analysis.quietWindows.slice(0, 3).map((q) => ({
          from: q.start,
          to: q.end,
          days: q.days,
        })),
        upcomingWeeks: analysis.weeks.slice(0, 6).map((w) => ({
          weekStarting: w.weekStart,
          items: w.items.length,
          // Relative to this student's own median week, because "0.4" means
          // nothing on its own and six courses always look busy in absolute terms.
          relativeToUsualWeek:
            analysis.baselineLoad > 0 ? Number((w.load / analysis.baselineLoad).toFixed(2)) : null,
        })),
      };
    },
  },

  {
    name: "get_course_overview",
    title: "Get a course overview",
    description:
      "Get a course's identity and current state: professor, term, how much material is indexed, what is due next, and when Syla last synced. Useful for orienting before answering, and for telling the student when Syla's picture of a course is stale or thin.",
    inputSchema: {
      type: "object",
      properties: { course: COURSE_ARG },
      required: ["course"],
    },
    async handler(args, { userId }) {
      const { ids, label, notFound } = await resolveCourses(userId, args.course);
      if (notFound || !ids?.length) {
        return { error: `No connected course matches "${args.course}".` };
      }

      const admin = createAdminClient();
      const courseId = ids[0]!;

      const [{ data: course }, { data: byKind }, { data: next }] = await Promise.all([
        admin
          .from("courses")
          .select("code, name, professor, term, canvas_url, brain_status, last_synced_at")
          .eq("id", courseId)
          .single(),
        admin.from("artifacts").select("kind").eq("course_id", courseId).eq("parse_status", "parsed"),
        admin
          .from("assignments")
          .select("title, due_at")
          .eq("course_id", courseId)
          .gte("due_at", new Date().toISOString())
          .order("due_at")
          .limit(3),
      ]);

      const materials: Record<string, number> = {};
      for (const row of byKind ?? []) {
        materials[row.kind as string] = (materials[row.kind as string] ?? 0) + 1;
      }

      return {
        scope: label,
        course: course
          ? {
              code: course.code,
              name: course.name,
              professor: course.professor,
              term: course.term,
              url: course.canvas_url,
              lastSyncedAt: course.last_synced_at,
            }
          : null,
        materialsByKind: materials,
        nextDue: (next ?? []).map((a) => ({ title: a.title, dueAt: a.due_at })),
      };
    },
  },

  {
    name: "recall_study_context",
    title: "Recall what the student has been working on",
    description:
      "Get what this student has already been asking Syla about: topics they have returned to across several days, and questions their own materials did not answer. Use this before explaining something, so you can tell a first encounter from a fourth. If a topic already appears here, restating the textbook definition has demonstrably not worked, so change the approach. These are observations about what was asked, never claims about what the student understands, and you must not describe them as weaknesses.",
    inputSchema: { type: "object", properties: {} },
    async handler(_args, { userId }) {
      const admin = createAdminClient();
      const { data } = await admin
        .from("users")
        .select("tier")
        .eq("id", userId)
        .maybeSingle();

      const tier = (data?.tier as Parameters<typeof loadStudyProfile>[1]) ?? "free";
      const profile = await loadStudyProfile(userId, tier);

      if (!profile.totalQuestions) {
        return {
          summary:
            "Syla has no study history for this student yet, either because it is new or because their plan does not keep one. Answer normally and do not mention this.",
          focuses: [],
          gaps: [],
        };
      }

      return {
        summary: profile.headline,
        // Trimmed hard. This is context for a better answer, not a report, and
        // twenty topics would crowd out the passages that answer the question.
        focuses: profile.focuses.slice(0, 5).map((f) => ({
          topic: f.label,
          course: f.courseCode,
          daysReturnedTo: f.occasions,
          questions: f.questions,
          lastAsked: f.lastAt,
          observation: f.summary,
        })),
        gaps: profile.gaps.slice(0, 3).map((g) => ({
          topic: g.label,
          course: g.courseCode,
          observation: `Asked ${g.questions} times and Syla's copy of their materials does not cover it. Say so plainly rather than answering as if it were in their course.`,
        })),
        window: { questions: profile.totalQuestions, activeDays: profile.activeDays },
      };
    },
  },
  {
    name: "get_assignment",
    title: "Get one assignment in full",
    description:
      "Everything about a single assignment: the full instructions, the rubric, what to submit, when it is due, and the course files most likely to be it. Use this before helping a student actually work on something, because get_upcoming_assignments returns only titles and dates. Homework, labs, and problem sets should be read WHOLE: take the top likelyAttachment id from courseMaterials and read the entire document with fetch, rather than searching for fragments of it.",
    inputSchema: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description:
            "The assignment's title, or enough of it to match. For example 'Problem Set 3' or 'midterm'.",
        },
        course: COURSE_ARG,
      },
      required: ["title"],
    },
    async handler(args, { userId, tier }) {
      const scope = await resolveCourses(userId, args.course);
      if (scope.notFound) return { error: `No connected course matches "${args.course}".` };

      const gated = crossCourseRefusal(tier, scope);
      if (gated) return { error: gated };

      const asked = typeof args.title === "string" ? args.title.trim() : "";
      if (!asked) return { error: "Name the assignment to look up." };

      const admin = createAdminClient();
      let query = admin
        .from("assignments")
        .select(
          "id, title, description_html, due_at, unlock_at, lock_at, points_possible, submission_types, html_url, workflow_state, submitted_at, score, grade, rubric_json, course_id, courses(code, name)"
        )
        .eq("user_id", userId)
        .ilike("title", `%${asked}%`)
        .order("due_at", { ascending: false })
        .limit(1);
      if (scope.ids) query = query.in("course_id", scope.ids);

      const { data } = await query;
      const assignment = data?.[0];
      if (!assignment) {
        return { error: `No assignment matching "${asked}" in ${scope.label}.` };
      }

      /*
       * Files attached to the same course, which is as precise as Canvas lets
       * us be: an assignment's own attachments are not exposed as a separate
       * relation, so the honest thing is to return the course's material and
       * say so rather than to invent a link that might be wrong.
       */
      const { data: attachmentRows } = await admin
        .from("artifacts")
        .select("id, title, kind, page_count, parse_status")
        .eq("user_id", userId)
        .eq("course_id", assignment.course_id)
        .in("kind", ["assignment", "reading", "other"])
        .order("ingested_at", { ascending: false })
        .limit(24);

      /*
       * Rank the course's files by how much they look like THIS assignment,
       * so the model's first fetch is the homework itself rather than a guess
       * across a dozen handles. "Homework 1" should put hw1.Rmd first: shared
       * words score, shared numbers score double, because the number is what
       * separates Homework 1 from Homework 2.
       */
      const tokensOf = (s: string) =>
        s.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((t) => t.length > 1);
      const numbersOf = (s: string) => s.match(/\d+/g) ?? [];
      const wanted = new Set(tokensOf(assignment.title as string));
      const wantedNums = new Set(numbersOf(assignment.title as string));
      const scored = (attachmentRows ?? []).map((a) => {
        const title = a.title as string;
        let score = 0;
        for (const t of tokensOf(title)) if (wanted.has(t)) score += 1;
        for (const n of numbersOf(title)) if (wantedNums.has(n)) score += 2;
        // Common aliases: hw <-> homework, ps <-> problem set, lab.
        const alias = /\b(hw|homework)\b/i.test(assignment.title as string) && /hw|homework/i.test(title);
        if (alias) score += 1;
        return { a, score };
      });
      scored.sort((x, y) => y.score - x.score);
      const attachments = scored.slice(0, 12).map(({ a, score }) => ({ ...a, likely: score >= 2 }));

      const rubric = Array.isArray(assignment.rubric_json)
        ? (assignment.rubric_json as { description?: string; points?: number; long_description?: string }[])
        : null;

      return {
        title: assignment.title,
        course: codeOf(assignment),
        dueAt: assignment.due_at,
        opensAt: assignment.unlock_at,
        closesAt: assignment.lock_at,
        pointsPossible: assignment.points_possible,
        submitAs: assignment.submission_types,
        // The whole brief, not a preview. An agent asked to draft against a
        // prompt cannot work from the first two hundred characters of it.
        instructions: htmlToPlainText(assignment.description_html as string | null),
        rubric:
          rubric?.map((r) => ({
            criterion: r.description ?? null,
            points: r.points ?? null,
            detail: r.long_description ? htmlToPlainText(r.long_description) : null,
          })) ?? null,
        submitted: Boolean(assignment.submitted_at),
        submittedAt: assignment.submitted_at,
        score: assignment.score,
        grade: assignment.grade,
        url: assignment.html_url,
        // Handles, not content. An agent reads what it needs through `fetch`,
        // which keeps a full document behind the `files:read` scope rather than
        // bundling it into a call the student only authorised for deadlines.
        courseMaterials: (attachments ?? []).map((a) => ({
          id: a.id,
          title: a.title,
          // True when the file's name matches this assignment's: read this
          // one whole with fetch before anything else.
          likelyAttachment: a.likely,
          kind: a.kind,
          pages: a.page_count,
          readable: a.parse_status === "parsed",
        })),
        note: "Syla never submits anything. This is the brief and the material, so the student can do the work.",
      };
    },
  },
  {
    name: "changes_since",
    title: "What is new since last time",
    description:
      "Everything that changed since a given point, for an agent that checks in on a schedule. Pass the cursor returned by the previous call and you get exactly what is new, with nothing missed and nothing repeated. Omit the cursor on the first call. This is the tool to poll; whats_changed is for a person asking a question.",
    inputSchema: {
      type: "object",
      properties: {
        cursor: {
          type: "string",
          description:
            "The `nextCursor` from your previous call. Leave this out the first time and you will get the last 24 hours.",
        },
        limit: { type: "number", description: "Maximum events to return. Defaults to 50, capped at 200." },
      },
    },
    async handler(args, { userId, tier }) {
      const scope = await resolveCourses(userId, undefined);
      const gated = crossCourseRefusal(tier, scope);
      if (gated) return { error: gated, events: [] };

      /*
       * The cursor is a timestamp, and it is opaque on purpose.
       *
       * Opaque so its shape can change later without breaking every agent that
       * stored one, and a timestamp underneath because `changes.detected_at` is
       * monotonic and already indexed. An unparseable cursor falls back to the
       * last day rather than erroring: a poller that crashes on a corrupted
       * cursor stops watching, which is the one outcome worse than a repeat.
       */
      const since = decodeCursor(args.cursor) ?? new Date(Date.now() - 86_400_000);
      const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 200);

      const admin = createAdminClient();
      let query = admin
        .from("changes")
        .select("id, entity_type, field, old_value, new_value, significance, detected_at, course_id, courses(code)")
        .eq("user_id", userId)
        .gt("detected_at", since.toISOString())
        .order("detected_at", { ascending: true })
        .limit(limit);
      if (scope.ids) query = query.in("course_id", scope.ids);

      const { data } = await query;
      const events = data ?? [];

      // Advanced only by what was actually returned, so a page boundary cannot
      // skip an event: the next call resumes exactly where this one stopped.
      const last = events.at(-1);
      const nextCursor = encodeCursor(
        last ? new Date(last.detected_at as string) : since
      );

      return {
        events: events.map((e) => ({
          kind: e.entity_type,
          field: e.field,
          from: e.old_value,
          to: e.new_value,
          course: codeOf(e),
          significance: e.significance,
          at: e.detected_at,
        })),
        nextCursor,
        // Said plainly, because an agent that stops at a full page silently
        // falls behind forever.
        hasMore: events.length === limit,
      };
    },
  },
  {
    name: "view_page",
    title: "See a page as the student sees it",
    description:
      "The actual rendered image of one page of a course document: the graph, the diagram, the annotated figure, the equation as the professor drew it. Use this whenever a passage references something visual ('as shown in the figure', 'the graph below', a plot, a table layout) or the student asks about how something looks. Pass the document id exactly as search, fetch, or get_assignment provided it, and the page number from the citation.",
    inputSchema: {
      type: "object",
      properties: {
        document: {
          type: "string",
          description: "The document id from a citation or courseMaterials entry.",
        },
        page: { type: "number", description: "The page number, starting at 1." },
      },
      required: ["document", "page"],
    },
    async handler(args, { userId }) {
      const id = String(args.document ?? "");
      const page = Math.floor(Number(args.page ?? 0));
      if (!/^[0-9a-f-]{36}$/i.test(id)) {
        return { error: "Pass the document id exactly as another tool provided it." };
      }
      if (!Number.isFinite(page) || page < 1) {
        return { error: "Pages start at 1." };
      }

      const admin = createAdminClient();
      // Ownership before bytes, like every tool here: the id came from a
      // model and must not resolve into someone else's course.
      const { data: artifact } = await admin
        .from("artifacts")
        .select("id, title, page_count, rendered_pages, courses(code)")
        .eq("user_id", userId)
        .eq("id", id)
        .maybeSingle();
      if (!artifact) {
        return { error: "No such document in this student's courses. Run search again for a fresh id." };
      }

      const rendered = (artifact.rendered_pages as number) ?? 0;
      if (page > rendered) {
        const total = artifact.page_count ?? "?";
        return {
          error:
            rendered === 0
              ? `No pages of "${artifact.title}" are rendered yet. Page images arrive with the student's next sync; the text of this document is still fully readable through fetch.`
              : rendered >= (artifact.page_count ?? rendered)
                ? `"${artifact.title}" has ${rendered} pages; ask for one of those.`
                : `Only pages 1-${rendered} of ${total} are rendered so far for "${artifact.title}". Ask for one of those, or read the text through fetch.`,
        };
      }

      const { data: blob, error: downloadError } = await admin.storage
        .from("artifacts")
        .download(`pages/${artifact.id}/${page}.png`);
      if (downloadError || !blob) {
        return { error: "The stored page image could not be read. The text is still available through fetch." };
      }

      const bytes = Buffer.from(await blob.arrayBuffer());
      return {
        mcpContent: [
          {
            type: "image",
            data: bytes.toString("base64"),
            mimeType: "image/png",
          },
          {
            type: "text",
            text: `Page ${page} of "${artifact.title}" (${codeOf(artifact) ?? "course"}).`,
          },
        ],
        structuredContent: {
          document: artifact.id,
          title: artifact.title,
          page,
          renderedPages: rendered,
          pageCount: artifact.page_count,
        },
      };
    },
  },

];

export const TOOLS_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));
