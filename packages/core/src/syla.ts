import { z } from "zod";

/**
 * Abuse ceilings on ingested data.
 *
 * These are not product limits: product limits (courses per plan, artifacts
 * per course, file bytes) live in plans.ts and are enforced where the cost is
 * incurred. These exist because the ingest endpoint accepts JSON from anything
 * holding a device token, which is to say from curl, and a schema with no
 * bounds is an invitation to write a gigabyte of "announcement" into Postgres.
 *
 * Each ceiling is set an order of magnitude above anything a real Canvas
 * course has produced (the heaviest observed course: 309 files, ~50
 * assignments), so a legitimate sync can never hit one. Hitting one is not a
 * plan problem, it is a hostile payload, and the whole request is refused.
 */
const SHORT = 512; // titles, names, codes, terms
const URL_MAX = 2048;
const ID_MAX = 128;
const HTML_MAX = 500_000; // one Canvas page or assignment body
const short = z.string().max(SHORT);
const urlish = z.string().max(URL_MAX);
const sourceId = z.string().max(ID_MAX);
const html = z.string().max(HTML_MAX);
const stamp = z.string().max(64);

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
  canvasCourseId: sourceId,
  code: short.nullable(),
  name: short,
  professor: short.nullable(),
  term: short.nullable(),
  termSourceId: sourceId.nullable().default(null),
  termStartsAt: stamp.nullable().default(null),
  termEndsAt: stamp.nullable().default(null),
  canvasUrl: urlish.nullable(),
});
export type SylaCourse = z.infer<typeof SylaCourse>;

export const SylaAssignment = z.object({
  canvasId: sourceId,
  title: short,
  descriptionHtml: html.nullable(),
  dueAt: stamp.nullable(),
  unlockAt: stamp.nullable(),
  lockAt: stamp.nullable(),
  pointsPossible: z.number().nullable(),
  submissionTypes: z.array(short).max(20),
  htmlUrl: urlish.nullable(),
  workflowState: short.nullable(),
  submittedAt: stamp.nullable(),
  score: z.number().nullable(),
  grade: short.nullable(),
  // Stored as JSON. Bounded by serialized size, because unknown shape means
  // unknown depth, and depth is where a small payload becomes a large row.
  rubric: z
    .unknown()
    .nullable()
    .refine((v) => JSON.stringify(v ?? null).length <= 200_000, "rubric too large"),
  updatedAtSource: stamp.nullable(),
});
export type SylaAssignment = z.infer<typeof SylaAssignment>;

export const SylaAnnouncement = z.object({
  canvasId: sourceId,
  title: short,
  bodyHtml: html.nullable(),
  author: short.nullable(),
  postedAt: stamp.nullable(),
  htmlUrl: urlish.nullable(),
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
  canvasId: sourceId,
  title: short,
  kind: ArtifactKind,
  sourceUrl: urlish,
  mime: short.nullable(),
  byteSize: z.number().nullable(),
  contentHash: z.string().max(128).nullable(),
  updatedAtSource: stamp.nullable(),
});
export type SylaFileRef = z.infer<typeof SylaFileRef>;

export const SylaPage = z.object({
  canvasId: sourceId,
  title: short,
  bodyHtml: html.nullable(),
  htmlUrl: urlish.nullable(),
  updatedAtSource: stamp.nullable(),
});
export type SylaPage = z.infer<typeof SylaPage>;

/** What the extension POSTs to /api/ingest after crawling one course. */
export const IngestPayload = z.object({
  schemaVersion: z.literal(1),
  canvasBaseUrl: urlish,
  collectedAt: stamp,
  course: SylaCourse,
  assignments: z.array(SylaAssignment).max(1_000).default([]),
  announcements: z.array(SylaAnnouncement).max(1_000).default([]),
  files: z.array(SylaFileRef).max(3_000).default([]),
  pages: z.array(SylaPage).max(1_000).default([]),
  /** Non-fatal problems worth surfacing in the dashboard rather than swallowing. */
  warnings: z.array(z.string().max(1_000)).max(50).default([]),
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
