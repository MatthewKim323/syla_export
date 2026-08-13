import "server-only";
import {
  type AcademicCalendar,
  LectureNote,
  NotePrefs,
  limitsFor,
  type NoteStatus,
  type PlanLimits,
  summarizeStudy,
  summarizeSources,
  type SourceReport,
  type StudyProfile,
  type Tier,
} from "@syla/core";
import { createClient } from "@/lib/supabase/server";
import { loadStudyProfile } from "@/lib/study";
import { cleanSourcePrefs } from "@/lib/source-prefs";

/**
 * Server-side reads for the control plane.
 *
 * All of these run on the user-scoped client, so RLS is doing the isolation.
 * Nothing here filters by user_id by hand, and nothing here should: if a query
 * in this file ever needs an explicit user filter, that means it is on the
 * admin client and belongs somewhere else.
 */

export interface Account {
  id: string;
  email: string;
  tier: Tier;
  limits: PlanLimits;
  /** Drives the billing card: past_due still entitles Pro but says so. */
  subscriptionStatus: string;
  /** Authentication proves identity; this is the separate question of entitlement. */
  accessStatus: "pending" | "approved" | "denied";
  /** How this student wants notes rendered. Applied at render, never at generation. */
  notePrefs: NotePrefs;
  institution: string | null;
  institutionUnitId: number | null;
  canvasBaseUrl: string | null;
  academicCalendar: AcademicCalendar | null;
  academicCalendarConfirmedAt: string | null;
  currentPeriodEnd: string | null;
  changesSeenAt: string | null;
  /** Whether Syla may email when a class stops syncing. Opt-out, so absent means yes. */
  alertsEnabled: boolean;
  subscription: {
    status: string;
    priceId: string;
    intervalMonths: 1 | 3 | 4;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  } | null;
}

export interface CourseRow {
  id: string;
  code: string | null;
  name: string;
  professor: string | null;
  term: string | null;
  canvasUrl: string | null;
  brainStatus: "empty" | "syncing" | "ready" | "attention" | "error";
  lastSyncedAt: string | null;
  artifactCount: number;
  chunkCount: number;
  nextDue: { title: string; dueAt: string } | null;
}

export interface AcademicTermRow {
  id: string;
  label: string;
  calendar: AcademicCalendar | null;
  startsOn: string | null;
  endsOn: string | null;
  status: "upcoming" | "current" | "archived";
}

export async function getCurrentTerm(): Promise<AcademicTermRow | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("academic_terms")
    .select("id, label, calendar, starts_on, ends_on, status")
    .eq("status", "current")
    .maybeSingle();
  if (!data) return null;
  return {
    id: data.id as string,
    label: data.label as string,
    calendar: data.calendar as AcademicCalendar | null,
    startsOn: data.starts_on as string | null,
    endsOn: data.ends_on as string | null,
    status: data.status as AcademicTermRow["status"],
  };
}

export interface DeviceRow {
  id: string;
  label: string | null;
  lastSeenAt: string | null;
  createdAt: string;
}

export async function getAccount(): Promise<Account | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await supabase
    .from("users")
    .select(
      "id, email, institution, institution_unit_id, canvas_base_url, academic_calendar, academic_calendar_confirmed_at, tier, subscription_status, current_period_end, changes_seen_at, access_status, note_prefs, alerts_enabled, billing_subscription_id, billing_price_id, billing_interval_months, subscription_cancel_at_period_end"
    )
    .eq("auth_user_id", user.id)
    .single();

  if (!data) return null;
  const tier = data.tier as Tier;
  return {
    id: data.id,
    email: data.email,
    tier,
    limits: limitsFor(tier),
    subscriptionStatus: data.subscription_status ?? "none",
    accessStatus: data.access_status,
    // Parsed rather than trusted: a column written by an older client should
    // fall back to defaults, not render an unrecognised layer as blank.
    notePrefs: NotePrefs.parse(data.note_prefs ?? {}),
    institution: data.institution as string | null,
    institutionUnitId: data.institution_unit_id as number | null,
    canvasBaseUrl: data.canvas_base_url as string | null,
    academicCalendar: data.academic_calendar as AcademicCalendar | null,
    academicCalendarConfirmedAt: data.academic_calendar_confirmed_at as string | null,
    currentPeriodEnd: data.current_period_end as string | null,
    // Defaults to on when the column is absent, matching the migration. A
    // missing value must not read as "they opted out", or an alert nobody
    // receives becomes the silent default.
    alertsEnabled: data.alerts_enabled !== false,
    changesSeenAt: data.changes_seen_at as string | null,
    subscription:
      data.billing_subscription_id && data.billing_price_id && data.billing_interval_months
        ? {
            status: data.subscription_status as string,
            priceId: data.billing_price_id as string,
            intervalMonths: data.billing_interval_months as 1 | 3 | 4,
            currentPeriodEnd: data.current_period_end as string | null,
            cancelAtPeriodEnd: Boolean(data.subscription_cancel_at_period_end),
          }
        : null,
  };
}

export interface ShellCourse {
  id: string;
  code: string | null;
  name: string;
  unreadChanges: number;
  needsRepair: boolean;
}

export interface ShellTerm {
  id: string | null;
  label: string;
  courses: ShellCourse[];
}

export interface AppShell {
  calendarLabel: "Quarter" | "Semester" | "Term";
  currentTerm: ShellTerm | null;
  previousTerms: ShellTerm[];
  unreadChanges: number;
  chatgptConnected: boolean;
}

/** Compact navigation read model. No lecture or source rows enter the shell. */
export async function getAppShell(account: Account): Promise<AppShell> {
  const supabase = await createClient();
  const [{ data: terms }, { data: courses }, assistants] = await Promise.all([
    supabase
      .from("academic_terms")
      .select("id, label, status, starts_on, ends_on")
      .order("starts_on", { ascending: false, nullsFirst: false }),
    supabase
      .from("courses")
      .select("id, code, name, term, academic_term_id, brain_status")
      .order("code", { ascending: true }),
    getAssistantConnections(),
  ]);

  const currentRow = (terms ?? []).find((term) => term.status === "current") ?? null;
  const fallbackLabel = [...new Set((courses ?? []).map((course) => course.term).filter(Boolean))]
    .sort((a, b) => termRank(b as string) - termRank(a as string))[0] as string | undefined;
  const currentIds = new Set(
    (courses ?? [])
      .filter((course) =>
        currentRow
          ? course.academic_term_id === currentRow.id
          : fallbackLabel
            ? course.term === fallbackLabel
            : true
      )
      .map((course) => course.id as string)
  );

  const { loadChangeDigest } = await import("@/lib/changes");
  const digest = await loadChangeDigest({
    userId: account.id,
    days: Math.min(account.limits.changeHistoryDays, 30),
    courseIds: currentIds.size ? [...currentIds] : null,
  }).catch(() => null);
  const unreadEvents = (digest?.events ?? []).filter(
    (event) =>
      event.salience >= 0.35 &&
      (!account.changesSeenAt || event.detectedAt > account.changesSeenAt)
  );
  const unreadByCourse = new Map<string, number>();
  for (const event of unreadEvents) {
    unreadByCourse.set(event.courseId, (unreadByCourse.get(event.courseId) ?? 0) + 1);
  }

  const toCourse = (course: NonNullable<typeof courses>[number]): ShellCourse => ({
    id: course.id as string,
    code: course.code as string | null,
    name: course.name as string,
    unreadChanges: unreadByCourse.get(course.id as string) ?? 0,
    needsRepair: course.brain_status === "error",
  });

  const currentCourses = (courses ?? []).filter((course) => currentIds.has(course.id as string));
  const currentTerm = currentCourses.length
    ? {
        id: (currentRow?.id as string | undefined) ?? null,
        label: (currentRow?.label as string | undefined) ?? fallbackLabel ?? "Current term",
        courses: currentCourses.map(toCourse),
      }
    : null;

  const previousTerms: ShellTerm[] = (terms ?? [])
    .filter((term) => term.id !== currentRow?.id)
    .map((term) => ({
      id: term.id as string,
      label: term.label as string,
      courses: (courses ?? [])
        .filter((course) => course.academic_term_id === term.id)
        .map(toCourse),
    }))
    .filter((term) => term.courses.length > 0);

  const attached = new Set(
    [...(currentTerm?.courses ?? []), ...previousTerms.flatMap((term) => term.courses)].map(
      (course) => course.id
    )
  );
  const legacyPrevious = (courses ?? []).filter(
    (course) => !attached.has(course.id as string) && !currentIds.has(course.id as string)
  );
  const legacyGroups = new Map<string, ShellCourse[]>();
  for (const course of legacyPrevious) {
    const label = (course.term as string | null) ?? "Earlier courses";
    const group = legacyGroups.get(label) ?? [];
    group.push(toCourse(course));
    legacyGroups.set(label, group);
  }
  for (const [label, groupedCourses] of legacyGroups) {
    previousTerms.push({ id: null, label, courses: groupedCourses });
  }

  return {
    calendarLabel:
      account.academicCalendar === "quarter"
        ? "Quarter"
        : account.academicCalendar === "semester"
          ? "Semester"
          : "Term",
    currentTerm,
    previousTerms,
    unreadChanges: unreadEvents.length,
    chatgptConnected: assistants.some((assistant) =>
      /chatgpt|openai/i.test(assistant.name)
    ),
  };
}

export async function getCourses(): Promise<CourseRow[]> {
  const supabase = await createClient();

  const { data: courses } = await supabase
    .from("courses")
    .select("id, code, name, professor, term, canvas_url, brain_status, last_synced_at")
    .order("code", { ascending: true });

  if (!courses?.length) return [];

  const ids = courses.map((c) => c.id);

  // Counts come from the course_stats view rather than being tallied here.
  // Fetching rows and counting them in JavaScript silently saturated at
  // PostgREST's 1000-row cap, so a 4,027-chunk corpus rendered as "1,000
  // indexed" with no error. A count that quietly stops going up is worse than
  // one that is missing, because it still looks authoritative.
  const [{ data: stats }, { data: upcoming }] = await Promise.all([
    supabase.from("course_stats").select("course_id, materials, chunks").in("course_id", ids),
    supabase
      .from("assignments")
      .select("course_id, title, due_at")
      .in("course_id", ids)
      .gte("due_at", new Date().toISOString())
      .order("due_at", { ascending: true }),
  ]);

  const statsByCourse = new Map(
    (stats ?? []).map((s) => [s.course_id as string, s as { materials: number; chunks: number }])
  );

  const nextDue = new Map<string, { title: string; dueAt: string }>();
  for (const row of upcoming ?? []) {
    if (!nextDue.has(row.course_id) && row.due_at) {
      nextDue.set(row.course_id, { title: row.title, dueAt: row.due_at });
    }
  }

  return courses.map((c) => ({
    id: c.id,
    code: c.code,
    name: c.name,
    professor: c.professor,
    term: c.term,
    canvasUrl: c.canvas_url,
    brainStatus: c.brain_status,
    lastSyncedAt: c.last_synced_at,
    // Parsed artifacts only, matching what list_courses reports over MCP. The
    // two surfaces used to disagree, because the dashboard also counted skipped
    // datasets and pending downloads.
    artifactCount: statsByCourse.get(c.id)?.materials ?? 0,
    chunkCount: statsByCourse.get(c.id)?.chunks ?? 0,
    nextDue: nextDue.get(c.id) ?? null,
  }));
}

export interface CourseDetail extends CourseRow {
  artifacts: {
    id: string;
    title: string;
    kind: string;
    parseStatus: string;
    sourceUrl: string | null;
    ingestedAt: string;
  }[];
  assignments: { id: string; title: string; dueAt: string | null; htmlUrl: string | null }[];
}

export async function getCourseDetail(courseId: string): Promise<CourseDetail | null> {
  const courses = await getCourses();
  const course = courses.find((c) => c.id === courseId);
  if (!course) return null;

  const supabase = await createClient();
  const [{ data: artifacts }, { data: assignments }] = await Promise.all([
    supabase
      .from("artifacts")
      .select("id, title, kind, parse_status, source_url, ingested_at")
      .eq("course_id", courseId)
      .order("ingested_at", { ascending: false })
      .limit(200),
    supabase
      .from("assignments")
      .select("id, title, due_at, html_url")
      .eq("course_id", courseId)
      .order("due_at", { ascending: true, nullsFirst: false })
      .limit(50),
  ]);

  return {
    ...course,
    artifacts: (artifacts ?? []).map((a) => ({
      id: a.id,
      title: a.title,
      kind: a.kind,
      parseStatus: a.parse_status,
      sourceUrl: a.source_url,
      ingestedAt: a.ingested_at,
    })),
    assignments: (assignments ?? []).map((a) => ({
      id: a.id,
      title: a.title,
      dueAt: a.due_at,
      htmlUrl: a.html_url,
    })),
  };
}

export async function getDevices(): Promise<DeviceRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("devices")
    .select("id, label, last_seen_at, created_at")
    .order("created_at", { ascending: false });

  return (data ?? []).map((d) => ({
    id: d.id,
    label: d.label,
    lastSeenAt: d.last_seen_at,
    createdAt: d.created_at,
  }));
}

export async function getGrants() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("mcp_grants")
    .select("id, platform, created_at, last_used_at")
    .is("revoked_at", null)
    .order("created_at", { ascending: false });
  return data ?? [];
}

/** Relative time that stays honest about "never". */
export function timeAgo(iso: string | null): string {
  if (!iso) return "never";
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60_000) return "just now";
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "yesterday" : `${days}d ago`;
}

export interface AssistantConnection {
  clientId: string;
  name: string;
  connectedAt: string;
  lastUsedAt: string | null;
}

/**
 * Assistants currently holding a live OAuth token.
 *
 * Grouped by client rather than listed per token: a student thinks in terms of
 * "ChatGPT is connected", not "ChatGPT holds one access and one refresh token,
 * and rotated twice this week".
 */
export async function getAssistantConnections(): Promise<AssistantConnection[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("oauth_tokens")
    .select("client_id, created_at, last_used_at, oauth_clients(client_name)")
    .is("revoked_at", null)
    .order("created_at", { ascending: false });

  const byClient = new Map<string, AssistantConnection>();
  for (const row of data ?? []) {
    const clientId = row.client_id as string;
    const c = row.oauth_clients as unknown;
    const name =
      (Array.isArray(c) ? (c[0] as { client_name?: string })?.client_name : (c as { client_name?: string } | null)?.client_name) ??
      "An assistant";

    const existing = byClient.get(clientId);
    if (!existing) {
      byClient.set(clientId, {
        clientId,
        name,
        connectedAt: row.created_at as string,
        lastUsedAt: (row.last_used_at as string | null) ?? null,
      });
    } else if (row.last_used_at && (!existing.lastUsedAt || row.last_used_at > existing.lastUsedAt)) {
      existing.lastUsedAt = row.last_used_at as string;
    }
  }
  return [...byClient.values()];
}

// ---------------------------------------------------------------------------
// The sidebar tree
// ---------------------------------------------------------------------------

export interface RailNote {
  id: string;
  title: string;
  lectureNumber: number | null;
  lectureDate: string | null;
  status: NoteStatus;
}

export interface RailCourse {
  id: string;
  code: string | null;
  name: string;
  notesReady: number;
  /** Parsed slide decks. The gap against notesReady is what could be written. */
  slideDecks: number;
  notes: RailNote[];
}

export interface RailTerm {
  name: string;
  /** The newest term by academic calendar, not by whichever synced last. */
  isCurrent: boolean;
  courses: RailCourse[];
}

const SEASON_ORDER: Record<string, number> = {
  winter: 0,
  spring: 1,
  summer: 2,
  fall: 3,
  autumn: 3,
};

/**
 * Sortable rank for a Canvas term string like "Spring 2026".
 *
 * Which term is current has to be decided from the academic calendar rather
 * than from `last_synced_at`, because re-syncing a finished course would
 * otherwise promote it back to the top of the sidebar and bury the classes the
 * student is actually taking.
 *
 * Unparseable terms sort last and keep their own group rather than being
 * folded into one, since two unrecognised term names are not evidence that
 * they are the same term.
 */
export function termRank(term: string | null): number {
  if (!term) return -1;
  const year = term.match(/\b(20\d{2})\b/)?.[1];
  if (!year) return -1;
  const season = term.toLowerCase().match(/winter|spring|summer|fall|autumn/)?.[0];
  return Number(year) * 10 + (season ? SEASON_ORDER[season] : 0);
}

/**
 * Everything the sidebar renders, in one call.
 *
 * `semesters` exists in the schema but nothing writes to it, so the grouping
 * key is the `term` string Canvas returns on the course. If semesters ever
 * gets populated this should switch to the foreign key, which is stable
 * against a school renaming its terms.
 */
export async function getRailTree(): Promise<RailTerm[]> {
  const supabase = await createClient();

  const { data: courses } = await supabase
    .from("courses")
    .select("id, code, name, term")
    .order("code", { ascending: true });

  if (!courses?.length) return [];
  const ids = courses.map((c) => c.id);

  const [{ data: stats }, { data: notes }] = await Promise.all([
    supabase
      .from("course_note_stats")
      .select("course_id, notes_ready, slide_decks")
      .in("course_id", ids),
    // Newest first. The rail truncates in the component rather than here, so
    // expanding "+N more" never needs another round trip.
    supabase
      .from("lecture_notes")
      .select("id, course_id, doc, lecture_number, lecture_date, status")
      .in("course_id", ids)
      .neq("status", "failed")
      .order("lecture_date", { ascending: false, nullsFirst: false }),
  ]);

  const statsBy = new Map(
    (stats ?? []).map((s) => [
      s.course_id as string,
      s as { notes_ready: number; slide_decks: number },
    ])
  );

  const notesBy = new Map<string, RailNote[]>();
  for (const n of notes ?? []) {
    const list = notesBy.get(n.course_id) ?? [];
    list.push({
      id: n.id,
      // The title lives inside the document. Falling back to the lecture
      // number keeps a still-generating row from rendering as blank.
      title:
        (n.doc as { title?: string } | null)?.title ??
        (n.lecture_number ? `Lecture ${n.lecture_number}` : "Untitled lecture"),
      lectureNumber: n.lecture_number,
      lectureDate: n.lecture_date,
      status: n.status as NoteStatus,
    });
    notesBy.set(n.course_id, list);
  }

  const byTerm = new Map<string, RailCourse[]>();
  for (const c of courses) {
    const term = c.term ?? "Unsorted";
    const list = byTerm.get(term) ?? [];
    list.push({
      id: c.id,
      code: c.code,
      name: c.name,
      notesReady: statsBy.get(c.id)?.notes_ready ?? 0,
      slideDecks: statsBy.get(c.id)?.slide_decks ?? 0,
      notes: notesBy.get(c.id) ?? [],
    });
    byTerm.set(term, list);
  }

  const terms = [...byTerm.entries()]
    .map(([name, courses]) => ({ name, isCurrent: false, courses }))
    .sort((a, b) => termRank(b.name) - termRank(a.name));

  // Exactly one term is current, and it is the newest one we could parse. When
  // no term parses at all, the first group is current rather than none of
  // them, so the sidebar is never entirely collapsed.
  if (terms.length) terms[0].isCurrent = true;

  return terms;
}

export interface LectureNoteDetail {
  id: string;
  status: NoteStatus;
  doc: LectureNote;
  courseId: string;
  courseCode: string | null;
  courseName: string;
  professor: string | null;
  lectureDate: string | null;
  /** The deck this was written from. Every citation chip points at it. */
  deckTitle: string;
  /** The stored deck, for the in-app slide viewer. Null if it was never stored. */
  deckId: string | null;
  deckUrl: string | null;
  deckPages: number | null;
  model: string | null;
}

/**
 * One note, with everything the reader header needs.
 *
 * The document is parsed rather than cast. A note written by an older prompt
 * can be missing fields the renderer now expects, and a schema default is a
 * much better outcome than a component reading undefined halfway down the page.
 */
export async function getLectureNote(noteId: string): Promise<LectureNoteDetail | null> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("lecture_notes")
    .select(
      // The join is named explicitly. lecture_notes has two foreign keys into
      // artifacts, the deck and the transcript, so a bare `artifacts(...)`
      // is ambiguous and PostgREST refuses the whole query rather than
      // guessing. That surfaced as every note 404ing, because the row came
      // back null and the page could not tell "no such note" from "bad query".
      "id, status, doc, lecture_date, model, course_id, courses(code, name, professor), artifact_id, artifacts!lecture_notes_artifact_id_fkey(title, source_url, page_count, blob_key)"
    )
    .eq("id", noteId)
    .single();

  // A failed query and a missing note are different things and must not look
  // the same. Returning null for both meant a broken join rendered as "404 page
  // not found", which sent us looking at routing while the real fault was an
  // ambiguous embed. Anything that is not simply "no such row" gets said out
  // loud.
  if (error && error.code !== "PGRST116") {
    console.error(`[getLectureNote] ${noteId}: ${error.message}`);
    throw new Error(`could not load note: ${error.message}`);
  }
  if (!data?.doc) return null;

  const parsed = LectureNote.safeParse(data.doc);
  if (!parsed.success) {
    // A note whose stored shape no longer matches the schema is a real defect,
    // usually a prompt change that outran a migration. Silently 404ing it hides
    // exactly the case worth knowing about.
    console.error(`[getLectureNote] ${noteId} failed to parse:`, parsed.error.issues.slice(0, 3));
    return null;
  }

  const course = data.courses as unknown as {
    code: string | null;
    name: string;
    professor: string | null;
  } | null;
  const deck = data.artifacts as unknown as {
    title: string;
    source_url: string | null;
    page_count: number | null;
    blob_key: string | null;
  } | null;

  return {
    id: data.id,
    status: data.status as NoteStatus,
    doc: parsed.data,
    courseId: data.course_id,
    courseCode: course?.code ?? null,
    courseName: course?.name ?? "",
    professor: course?.professor ?? null,
    lectureDate: data.lecture_date,
    deckTitle: deck?.title ?? "",
    // Only when the bytes exist. Without a blob there is nothing to open, and
    // the citation chip should fall back to Canvas rather than to a 404.
    deckId: deck?.blob_key ? (data.artifact_id as string) : null,
    deckUrl: deck?.source_url ?? null,
    deckPages: deck?.page_count ?? null,
    model: data.model,
  };
}

/**
 * The student's own study profile.
 *
 * Deliberately its own read rather than a field on `getAccount`: it is only
 * rendered on the one page that can also erase it, and loading a memory into
 * every page that happens to need an email address is how a feature ends up
 * being computed for people who never look at it.
 */
export async function getStudyProfile(): Promise<StudyProfile> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return summarizeStudy([]);

  const { data } = await supabase
    .from("users")
    .select("id, tier")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (!data) return summarizeStudy([]);

  return loadStudyProfile(data.id as string, data.tier as Tier);
}

/**
 * Everything Syla holds for one course, and what it cannot reach.
 *
 * Reads `artifact_index_status` rather than `artifacts` because the question is
 * whether a file is findable, and that is a fact about its chunks rather than
 * about a status column written before the work finished.
 */
export async function getCourseSources(courseId: string): Promise<SourceReport> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("artifact_index_status")
    .select(
      "artifact_id, title, kind, page_count, byte_size, mime, source_url, ingested_at, chunks, embedded, parse_status, parse_error"
    )
    .eq("course_id", courseId)
    .order("ingested_at", { ascending: false })
    .limit(500);

  return summarizeSources(
    (data ?? []).map((r) => ({
      artifactId: r.artifact_id as string,
      title: r.title as string,
      kind: r.kind as string,
      pageCount: (r.page_count as number | null) ?? null,
      byteSize: (r.byte_size as number | null) ?? null,
      mime: (r.mime as string | null) ?? null,
      sourceUrl: (r.source_url as string | null) ?? null,
      ingestedAt: r.ingested_at as string,
      chunks: Number(r.chunks ?? 0),
      embedded: Number(r.embedded ?? 0),
      parseStatus: r.parse_status as string,
      parseError: (r.parse_error as string | null) ?? null,
    }))
  );
}

export interface SyncRunRow {
  id: string;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  counts: Record<string, number> | null;
  error: string | null;
  filesVia: string | null;
  warnings: string[];
}

/** Recent sync attempts for a course, newest first. */
export async function getSyncRuns(courseId: string, limit = 6): Promise<SyncRunRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("sync_runs")
    .select("id, status, started_at, finished_at, counts_json, error, files_via, warnings")
    .eq("course_id", courseId)
    .order("started_at", { ascending: false })
    .limit(limit);

  return (data ?? []).map((r) => ({
    id: r.id as string,
    status: r.status as string,
    startedAt: r.started_at as string,
    finishedAt: (r.finished_at as string | null) ?? null,
    counts: (r.counts_json as Record<string, number> | null) ?? null,
    error: (r.error as string | null) ?? null,
    filesVia: (r.files_via as string | null) ?? null,
    warnings: (r.warnings as string[] | null) ?? [],
  }));
}

// ---------------------------------------------------------------------------
// Connections
// ---------------------------------------------------------------------------

export type IntegrationState = "connected" | "paused" | "partial" | "available";

export interface Integration {
  key: "canvas" | "chatgpt";
  name: string;
  state: IntegrationState;
  /** The true current status, or null when there is nothing to report. */
  detail: string | null;
}

export interface ConnectionsView {
  integrations: Integration[];
  /** Account-wide switch. Off pauses future ingestion and keeps existing state. */
  canvasEnabled: boolean;
  /** Appearance of the pill, editable here. */
  panel: { position?: string; collapsed?: string };
  /**
   * Whether the pill is actually running, as reported by the extension.
   *
   * Null means no extension has ever reported, which is genuinely different
   * from off: one is "we do not know yet", the other is "we know it is not on".
   * A settings page that collapses those two lies about one of them.
   */
  pillEnabled: boolean | null;
  problems: { courseId: string | null; label: string; detail: string }[];
}

/**
 * Everything the Connections page needs, grouped the way a student thinks.
 *
 * The page used to be organised by machinery: Plan, Browsers, Assistants. That
 * is how the system is built, not how anyone looks for things. Somebody
 * wanting to know whether ChatGPT can see their classes should find one row
 * called ChatGPT, not deduce it from a browser list and an OAuth grant list.
 */
export async function getConnectionsView(): Promise<ConnectionsView> {
  const supabase = await createClient();

  const authUserId = (await supabase.auth.getUser()).data.user?.id ?? "";
  const [devices, assistants, { data: panelRow }, { data: sourceRow }, { count: courseCount }, { data: failedCourses }, { data: failedRuns }] =
    await Promise.all([
      getDevices(),
      getAssistantConnections(),
      supabase
        .from("users")
        .select("panel_prefs")
        .eq("auth_user_id", authUserId)
        .maybeSingle(),
      supabase
        .from("users")
        .select("source_prefs")
        .eq("auth_user_id", authUserId)
        .maybeSingle(),
      supabase.from("courses").select("id", { count: "exact", head: true }),
      supabase.from("courses").select("id, code, name").eq("brain_status", "error"),
      supabase
        .from("sync_runs")
        .select("course_id, error, started_at, courses(code, name)")
        .eq("status", "failed")
        .order("started_at", { ascending: false })
        .limit(5),
    ]);

  const prefs = (panelRow?.panel_prefs ?? {}) as Record<string, string>;
  const sourcePrefs = cleanSourcePrefs(sourceRow?.source_prefs);
  const canvasEnabled = sourcePrefs.canvas.enabled;
  const pillEnabled = prefs.pillEnabled === "on" ? true : prefs.pillEnabled === "off" ? false : null;

  // Assistants identify themselves at OAuth registration, so a connection can
  // be attributed to the product it came from rather than listed generically.
  const named = (needle: string) =>
    assistants.find((a) => a.name.toLowerCase().includes(needle)) ?? null;
  const chatgpt = named("chatgpt") ?? named("openai");

  const lastSync = devices
    .map((d) => d.lastSeenAt)
    .filter((v): v is string => Boolean(v))
    .sort()
    .at(-1) ?? null;

  const integrations: Integration[] = [
    {
      key: "canvas",
      name: "Canvas",
      state: devices.length ? (canvasEnabled ? "connected" : "paused") : "available",
      detail: devices.length
        ? `${courseCount ?? 0} ${courseCount === 1 ? "course" : "courses"} · ${devices.length} ${devices.length === 1 ? "browser" : "browsers"} · last active ${timeAgo(lastSync)}`
        : null,
    },
    {
      key: "chatgpt",
      name: "ChatGPT",
      // Partial is the honest state when the connector works but the pill does
      // not, because those are two different things a student may want.
      state:
        chatgpt && pillEnabled
          ? "connected"
          : chatgpt || pillEnabled === true
            ? "partial"
            : "available",
      detail: chatgpt
        ? `Connected ${timeAgo(chatgpt.connectedAt)}${chatgpt.lastUsedAt ? ` · last asked ${timeAgo(chatgpt.lastUsedAt)}` : ""}`
        : null,
    },
  ];

  const problems = new Map<string, { courseId: string | null; label: string; detail: string }>();
  for (const course of failedCourses ?? []) {
    problems.set(`course:${course.id}`, {
      courseId: course.id as string,
      label: (course.code as string | null) ?? (course.name as string),
      detail: "Course indexing failed. Reconnect Canvas and run a fresh sync.",
    });
  }
  for (const run of failedRuns ?? []) {
    const joined = run.courses as unknown;
    const course = Array.isArray(joined)
      ? (joined[0] as { code?: string; name?: string } | undefined)
      : (joined as { code?: string; name?: string } | null);
    problems.set(`run:${run.course_id ?? run.started_at}`, {
      courseId: (run.course_id as string | null) ?? null,
      label: course?.code ?? course?.name ?? "Canvas sync",
      detail: (run.error as string | null) ?? "The latest sync failed before it completed.",
    });
  }

  return { integrations, canvasEnabled, panel: prefs, pillEnabled, problems: [...problems.values()] };
}
