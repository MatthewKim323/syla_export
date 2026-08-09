import { z } from "zod";
import {
  ArtifactKind,
  type SylaAnnouncement,
  type SylaAssignment,
  type SylaCourse,
  type SylaFileRef,
  type SylaPage,
} from "./syla";

/**
 * Canvas connector.
 *
 * Institutional developer keys are effectively unobtainable for a consumer
 * product, so Syla does not use them. Instead the extension calls the same
 * `/api/v1/*` endpoints Canvas's own frontend uses, authenticated by the
 * student's existing session cookie. No password, no token, no admin approval,
 * and it works at every Canvas school.
 *
 * Everything here is deliberately permissive on input and strict on output.
 * Canvas responses vary by version, school theme, and enabled features, so a
 * missing field must degrade one value rather than fail an entire sync.
 */

// ---------------------------------------------------------------------------
// endpoints
// ---------------------------------------------------------------------------

const qs = (params: Record<string, string | number | boolean | string[] | undefined>): string => {
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const v of value) out.append(`${key}[]`, v);
    } else {
      out.append(key, String(value));
    }
  }
  const s = out.toString();
  return s ? `?${s}` : "";
};

export const PER_PAGE = 100;

export const canvasEndpoints = {
  /** Cheapest possible check that the session cookie is live. */
  self: () => `/api/v1/users/self`,

  activeCourses: () =>
    `/api/v1/courses${qs({
      enrollment_state: "active",
      per_page: PER_PAGE,
      include: ["teachers", "term", "syllabus_body", "total_scores"],
    })}`,

  assignments: (courseId: string) =>
    `/api/v1/courses/${courseId}/assignments${qs({
      per_page: PER_PAGE,
      order_by: "due_at",
      include: ["submission"],
    })}`,

  announcements: (courseId: string) =>
    `/api/v1/courses/${courseId}/discussion_topics${qs({
      only_announcements: true,
      per_page: PER_PAGE,
    })}`,

  files: (courseId: string) =>
    `/api/v1/courses/${courseId}/files${qs({ per_page: PER_PAGE, sort: "updated_at" })}`,

  modules: (courseId: string) =>
    `/api/v1/courses/${courseId}/modules${qs({ per_page: PER_PAGE, include: ["items"] })}`,

  pages: (courseId: string) =>
    `/api/v1/courses/${courseId}/pages${qs({ per_page: PER_PAGE })}`,

  page: (courseId: string, url: string) => `/api/v1/courses/${courseId}/pages/${url}`,

  enrollments: () =>
    `/api/v1/users/self/enrollments${qs({ state: ["active"], per_page: PER_PAGE })}`,

  upcoming: () => `/api/v1/users/self/upcoming_events`,
} as const;

/**
 * Canvas paginates with RFC 5988 Link headers rather than offsets. Returns the
 * next URL or null. Callers must follow this; a first page is not a course.
 */
export function nextPageUrl(linkHeader: string | null): string | null {
  if (!linkHeader) return null;
  for (const part of linkHeader.split(",")) {
    const match = part.match(/<([^>]+)>\s*;\s*rel="next"/);
    if (match?.[1]) return match[1];
  }
  return null;
}

// ---------------------------------------------------------------------------
// raw Canvas shapes
// ---------------------------------------------------------------------------

/** Canvas ids arrive as numbers, sometimes as strings. Normalize to string. */
const id = z.union([z.number(), z.string()]).transform((v) => String(v));
const maybeString = z.string().nullish().transform((v) => v ?? null);
const maybeNumber = z.number().nullish().transform((v) => v ?? null);

export const RawCourse = z
  .object({
    id,
    name: z.string().nullish(),
    course_code: z.string().nullish(),
    enrollment_term_id: id.nullish(),
    term: z
      .object({
        id: id.nullish(),
        name: z.string().nullish(),
        start_at: maybeString,
        end_at: maybeString,
      })
      .nullish(),
    teachers: z.array(z.object({ display_name: z.string().nullish() })).nullish(),
    syllabus_body: z.string().nullish(),
    // Canvas omits access_restricted_by_date entirely on normal courses.
    access_restricted_by_date: z.boolean().nullish(),
  })
  .loose();
export type RawCourse = z.infer<typeof RawCourse>;

export const RawAssignment = z
  .object({
    id,
    name: z.string().nullish(),
    description: z.string().nullish(),
    due_at: maybeString,
    unlock_at: maybeString,
    lock_at: maybeString,
    points_possible: maybeNumber,
    submission_types: z.array(z.string()).nullish(),
    html_url: maybeString,
    workflow_state: maybeString,
    updated_at: maybeString,
    rubric: z.unknown().nullish(),
    submission: z
      .object({
        submitted_at: maybeString,
        score: maybeNumber,
        grade: maybeString,
      })
      .nullish(),
  })
  .loose();
export type RawAssignment = z.infer<typeof RawAssignment>;

export const RawAnnouncement = z
  .object({
    id,
    title: z.string().nullish(),
    message: z.string().nullish(),
    posted_at: maybeString,
    created_at: maybeString,
    html_url: maybeString,
    author: z.object({ display_name: z.string().nullish() }).nullish(),
    user_name: z.string().nullish(),
  })
  .loose();
export type RawAnnouncement = z.infer<typeof RawAnnouncement>;

export const RawFile = z
  .object({
    id,
    display_name: z.string().nullish(),
    filename: z.string().nullish(),
    "content-type": z.string().nullish(),
    content_type: z.string().nullish(),
    url: z.string().nullish(),
    size: maybeNumber,
    updated_at: maybeString,
    locked_for_user: z.boolean().nullish(),
  })
  .loose();
export type RawFile = z.infer<typeof RawFile>;

export const RawPage = z
  .object({
    page_id: id.nullish(),
    url: z.string().nullish(),
    title: z.string().nullish(),
    body: z.string().nullish(),
    html_url: maybeString,
    updated_at: maybeString,
  })
  .loose();
export type RawPage = z.infer<typeof RawPage>;

// ---------------------------------------------------------------------------
// normalizers
// ---------------------------------------------------------------------------

export function normalizeCourse(raw: RawCourse, baseUrl: string): SylaCourse {
  return {
    canvasCourseId: raw.id,
    code: raw.course_code ?? null,
    name: raw.name ?? raw.course_code ?? `Course ${raw.id}`,
    professor: raw.teachers?.[0]?.display_name ?? null,
    term: raw.term?.name ?? null,
    termSourceId: raw.term?.id ?? raw.enrollment_term_id ?? null,
    termStartsAt: raw.term?.start_at ?? null,
    termEndsAt: raw.term?.end_at ?? null,
    canvasUrl: `${baseUrl.replace(/\/$/, "")}/courses/${raw.id}`,
  };
}

export function normalizeAssignment(raw: RawAssignment): SylaAssignment {
  return {
    canvasId: raw.id,
    title: raw.name ?? `Assignment ${raw.id}`,
    descriptionHtml: raw.description ?? null,
    dueAt: raw.due_at,
    unlockAt: raw.unlock_at,
    lockAt: raw.lock_at,
    pointsPossible: raw.points_possible,
    submissionTypes: raw.submission_types ?? [],
    htmlUrl: raw.html_url,
    workflowState: raw.workflow_state,
    submittedAt: raw.submission?.submitted_at ?? null,
    score: raw.submission?.score ?? null,
    grade: raw.submission?.grade ?? null,
    rubric: raw.rubric ?? null,
    updatedAtSource: raw.updated_at,
  };
}

export function normalizeAnnouncement(raw: RawAnnouncement): SylaAnnouncement {
  return {
    canvasId: raw.id,
    title: raw.title ?? "Announcement",
    bodyHtml: raw.message ?? null,
    author: raw.author?.display_name ?? raw.user_name ?? null,
    postedAt: raw.posted_at ?? raw.created_at,
    htmlUrl: raw.html_url,
  };
}

export function normalizeFile(raw: RawFile): SylaFileRef | null {
  // Locked files 403 on download. Skipping them here keeps the failure out of
  // the pipeline instead of surfacing as a mysterious parse error later.
  if (raw.locked_for_user) return null;
  if (!raw.url) return null;

  const title = raw.display_name ?? raw.filename ?? `File ${raw.id}`;
  return {
    canvasId: raw.id,
    title,
    kind: classifyArtifact(title),
    sourceUrl: raw.url,
    mime: raw["content-type"] ?? raw.content_type ?? null,
    byteSize: raw.size,
    contentHash: null, // computed by the extension after download
    updatedAtSource: raw.updated_at,
  };
}

export function normalizePage(raw: RawPage): SylaPage | null {
  const canvasId = raw.page_id ?? raw.url;
  if (!canvasId) return null;
  return {
    canvasId: String(canvasId),
    title: raw.title ?? "Page",
    bodyHtml: raw.body ?? null,
    htmlUrl: raw.html_url,
    updatedAtSource: raw.updated_at,
  };
}

/**
 * Best-effort kind from a filename.
 *
 * Filename is a weak signal, so this only has to be better than "other". A real
 * classifier over extracted content runs server-side during parsing and is
 * allowed to overwrite whatever this guesses.
 */
export function classifyArtifact(title: string): ArtifactKind {
  const t = title.toLowerCase();
  if (/syllabus|course\s*info|greensheet/.test(t)) return "syllabus";
  if (/rubric|grading\s*criteria/.test(t)) return "rubric";
  if (/lecture|slide|deck|lec\d|week\s*\d|chapter\s*\d|ch\d+/.test(t)) return "slides";
  if (/reading|article|paper|textbook|excerpt/.test(t)) return "reading";
  if (/homework|hw\d|problem\s*set|ps\d|assignment|lab\d|worksheet|exam|midterm|final|quiz|practice/.test(t))
    return "assignment";
  if (/transcript|recording|captions?/.test(t)) return "transcript";
  if (/notes?/.test(t)) return "note";
  return "other";
}

/**
 * Canvas hosts are not just *.instructure.com. Many schools front Canvas on
 * their own domain (canvas.school.edu, elearn.college.edu), so host matching alone
 * is unreliable; the extension confirms by calling `self()` and checking for a
 * Canvas-shaped response.
 */
export function looksLikeCanvasHost(hostname: string): boolean {
  return (
    hostname.endsWith(".instructure.com") ||
    /(^|\.)canvas\./.test(hostname) ||
    /(^|\.)(elearn|learn|courses|lms)\./.test(hostname)
  );
}
