import { z } from "zod";

/**
 * Syla's internal academic model.
 *
 * These are the shapes the rest of the system speaks. Every source connector
 * (Canvas today, Gmail and Drive later) is responsible for producing these, so
 * nothing downstream of ingestion ever has to know a learning-management
 * system's quirks.
 */

export const ArtifactKind = z.enum([
  "syllabus",
  "slides",
  "reading",
  "assignment",
  /** Old exams and their solutions. Distinct from current assignment
   *  instructions because their value inverts by question type. */
  "past_exam",
  "announcement",
  "page",
  "note",
  "rubric",
  "transcript",
  "other",
]);
export type ArtifactKind = z.infer<typeof ArtifactKind>;

export const SylaCourse = z.object({
  canvasCourseId: z.string(),
  code: z.string().nullable(),
  name: z.string(),
  professor: z.string().nullable(),
  term: z.string().nullable(),
  termSourceId: z.string().nullable().default(null),
  termStartsAt: z.string().nullable().default(null),
  termEndsAt: z.string().nullable().default(null),
  canvasUrl: z.string().nullable(),
});
export type SylaCourse = z.infer<typeof SylaCourse>;

export const SylaAssignment = z.object({
  canvasId: z.string(),
  title: z.string(),
  descriptionHtml: z.string().nullable(),
  dueAt: z.string().nullable(),
  unlockAt: z.string().nullable(),
  lockAt: z.string().nullable(),
  pointsPossible: z.number().nullable(),
  submissionTypes: z.array(z.string()),
  htmlUrl: z.string().nullable(),
  workflowState: z.string().nullable(),
  submittedAt: z.string().nullable(),
  score: z.number().nullable(),
  grade: z.string().nullable(),
  rubric: z.unknown().nullable(),
  updatedAtSource: z.string().nullable(),
});
export type SylaAssignment = z.infer<typeof SylaAssignment>;

export const SylaAnnouncement = z.object({
  canvasId: z.string(),
  title: z.string(),
  bodyHtml: z.string().nullable(),
  author: z.string().nullable(),
  postedAt: z.string().nullable(),
  htmlUrl: z.string().nullable(),
});
export type SylaAnnouncement = z.infer<typeof SylaAnnouncement>;

/**
 * A file the extension found but has not necessarily uploaded yet.
 *
 * The extension sends the manifest first and the server replies with the subset
 * it has never seen, keyed by contentHash. Re-syncing a course the student has
 * already connected should cost close to nothing.
 */
export const SylaFileRef = z.object({
  canvasId: z.string(),
  title: z.string(),
  kind: ArtifactKind,
  sourceUrl: z.string(),
  mime: z.string().nullable(),
  byteSize: z.number().nullable(),
  contentHash: z.string().nullable(),
  updatedAtSource: z.string().nullable(),
});
export type SylaFileRef = z.infer<typeof SylaFileRef>;

export const SylaPage = z.object({
  canvasId: z.string(),
  title: z.string(),
  bodyHtml: z.string().nullable(),
  htmlUrl: z.string().nullable(),
  updatedAtSource: z.string().nullable(),
});
export type SylaPage = z.infer<typeof SylaPage>;

/** What the extension POSTs to /api/ingest after crawling one course. */
export const IngestPayload = z.object({
  schemaVersion: z.literal(1),
  canvasBaseUrl: z.string(),
  collectedAt: z.string(),
  course: SylaCourse,
  assignments: z.array(SylaAssignment).default([]),
  announcements: z.array(SylaAnnouncement).default([]),
  files: z.array(SylaFileRef).default([]),
  pages: z.array(SylaPage).default([]),
  /** Non-fatal problems worth surfacing in the dashboard rather than swallowing. */
  warnings: z.array(z.string()).default([]),
  /**
   * Why this sync is happening.
   *
   * `scheduled` is the background alarm; `manual` is a student pressing the
   * button. The tier's `minSyncIntervalMinutes` floor applies only to the
   * first, because a floor on the second would mean a free student who clicks
   * Sync now is told to come back in twelve hours, which is not a plan
   * difference, it is a broken button.
   *
   * Defaults to `manual`, so an older extension that does not send it keeps
   * working exactly as it does today rather than being throttled by a field it
   * has never heard of.
   *
   * A modified extension can obviously claim `manual` forever. That is fine and
   * expected: this field expresses a product cadence, not a security boundary.
   * What actually bounds a lying client is the ingest rate limit and the spend
   * ceiling, both of which it cannot talk its way past.
   */
  trigger: z.enum(["scheduled", "manual"]).default("manual"),
});
export type IngestPayload = z.infer<typeof IngestPayload>;

export const IngestResponse = z.object({
  courseId: z.string(),
  syncRunId: z.string(),
  /** Files the server has no bytes for yet. The extension uploads only these. */
  needFiles: z.array(
    z.object({
      artifactId: z.string(),
      canvasId: z.string(),
      title: z.string(),
      sourceUrl: z.string().nullable(),
    })
  ),
  changesDetected: z.number(),
});
export type IngestResponse = z.infer<typeof IngestResponse>;

/**
 * A citation. Every passage Syla hands an LLM carries one.
 *
 * The product promise is that a student can verify any answer, so a passage
 * without a resolvable source is a bug, not a degraded result.
 */
export const Citation = z.object({
  /** Our artifact uuid. Lets a client fetch the full document without a title lookup. */
  artifactId: z.string(),
  artifact: z.string(),
  course: z.string(),
  kind: ArtifactKind,
  page: z.number().nullable(),
  section: z.string().nullable(),
  date: z.string().nullable(),
  url: z.string().nullable(),
});
export type Citation = z.infer<typeof Citation>;

export const Passage = z.object({
  text: z.string(),
  citation: Citation,
  score: z.number(),
});
export type Passage = z.infer<typeof Passage>;

/**
 * Told to the model on every retrieval so it can distinguish "Syla has nothing
 * on this" from "the answer is no". Without it, models fill the gap themselves.
 */
export const Coverage = z.object({
  materialsIndexed: z.number(),
  lastSyncedAt: z.string().nullable(),
  scope: z.string(),
});
export type Coverage = z.infer<typeof Coverage>;

export const RetrievalResult = z.object({
  passages: z.array(Passage),
  coverage: Coverage,
});
export type RetrievalResult = z.infer<typeof RetrievalResult>;
