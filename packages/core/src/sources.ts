/**
 * What Syla actually holds, and what it cannot find.
 *
 * The first thing anyone doubts about a tool like this is whether their files
 * really went in. `parse_status` cannot answer that, because it records whether
 * a file was read rather than whether it can be found: a document can parse
 * cleanly and still be invisible if its chunks were never embedded, and it can
 * sit at "pending" while being perfectly searchable because the status was
 * written before the work finished.
 *
 * So state is derived from the chunks that exist. The rule throughout is that a
 * screen claiming to be the honest answer has to lead with the bad news, since
 * a list that shows 345 successes and buries 15 silent skips is a list that
 * reads as fine while a student's textbook is missing.
 */

export type SourceState =
  /** Chunked and embedded. Retrieval can return it. */
  | "searchable"
  /** Read and chunked, but not embedded: keyword search finds it, meaning does not. */
  | "partial"
  /** Still being worked on. */
  | "processing"
  /** Deliberately not indexed, usually an unsupported type. */
  | "skipped"
  /** Tried and failed. */
  | "failed";

export interface SourceRow {
  artifactId: string;
  title: string;
  kind: string;
  pageCount: number | null;
  byteSize: number | null;
  mime: string | null;
  sourceUrl: string | null;
  ingestedAt: string;
  chunks: number;
  embedded: number;
  parseStatus: string;
  parseError: string | null;
}

export interface Source extends SourceRow {
  state: SourceState;
  /** One sentence a student can act on, or null when there is nothing to say. */
  note: string | null;
}

export interface SourceSummary {
  total: number;
  searchable: number;
  /** Everything not fully searchable, which is the number worth leading with. */
  unreachable: number;
  chunks: number;
  byState: Record<SourceState, number>;
  /** One line for the top of the screen. Null only when there are no sources. */
  headline: string | null;
}

export interface SourceReport {
  summary: SourceSummary;
  /** Problems first, then the rest, each newest first. */
  sources: Source[];
}

/** Types Canvas serves that carry no extractable text. Skipping them is correct. */
const NO_TEXT = /\.(png|jpe?g|gif|svg|webp|mp4|mov|avi|mp3|wav|zip)$/i;

/**
 * Datasets, which are course material even though they are not documents.
 *
 * Worth separating from "could not read this". A statistics course ships its
 * data alongside its slides, and fourteen of one real course's files are csvs.
 * Telling a student Syla failed on them is wrong twice over: it did not fail,
 * and they are not documents. What is true is that Syla does not index them
 * yet, and saying that plainly is better than implying breakage.
 */
const DATA_FILE = /\.(csv|tsv|json|parquet|xlsx?|dta|sav|rds?)$/i;

function stateOf(r: SourceRow): SourceState {
  if (r.parseStatus === "failed") return "failed";
  // Derived before status is trusted. A file with embedded chunks is findable
  // no matter what its status column says, and saying otherwise would send a
  // student looking for a problem that does not exist.
  if (r.embedded > 0) return "searchable";
  if (r.chunks > 0) return "partial";
  if (r.parseStatus === "skipped") return "skipped";
  return "processing";
}

function noteFor(r: SourceRow, state: SourceState): string | null {
  switch (state) {
    case "failed":
      // The real error, trimmed rather than replaced. "Something went wrong" is
      // unactionable, and the underlying message is usually specific enough to
      // tell a student whether re-uploading would help.
      return r.parseError ? r.parseError.slice(0, 160) : "Syla could not read this file.";
    case "skipped":
      if (NO_TEXT.test(r.title)) return "No text to index. Syla reads documents, not media.";
      if (DATA_FILE.test(r.title)) {
        return "A dataset rather than a document. Syla does not index data files yet, so ask your assistant about it directly.";
      }
      return "Not indexed. Syla could not get text out of this one.";
    case "partial":
      return "Found by keyword but not by meaning, because it has not been embedded yet.";
    case "processing":
      return "Still being processed. This usually clears within a few minutes of a sync.";
    case "searchable":
      return null;
  }
}

/** Problems first. Within a group, newest first. */
const ORDER: Record<SourceState, number> = {
  failed: 0,
  partial: 1,
  processing: 2,
  skipped: 3,
  searchable: 4,
};

export function summarizeSources(rows: SourceRow[]): SourceReport {
  const sources: Source[] = rows.map((r) => {
    const state = stateOf(r);
    return { ...r, state, note: noteFor(r, state) };
  });

  sources.sort(
    (a, b) =>
      ORDER[a.state] - ORDER[b.state] || b.ingestedAt.localeCompare(a.ingestedAt)
  );

  const byState: Record<SourceState, number> = {
    searchable: 0,
    partial: 0,
    processing: 0,
    skipped: 0,
    failed: 0,
  };
  for (const s of sources) byState[s.state]++;

  const total = sources.length;
  const searchable = byState.searchable;
  const chunks = sources.reduce((n, s) => n + s.chunks, 0);

  return {
    summary: {
      total,
      searchable,
      unreachable: total - searchable,
      chunks,
      byState,
      headline: headlineFor(total, searchable, byState),
    },
    sources,
  };
}

function headlineFor(
  total: number,
  searchable: number,
  byState: Record<SourceState, number>
): string | null {
  if (!total) return null;
  if (searchable === total) {
    return `All ${total} files are indexed and searchable.`;
  }

  // Ordered by how much a student should care, not by count. A single failed
  // file matters more than ten skipped images.
  const problems: string[] = [];
  if (byState.failed) problems.push(`${byState.failed} could not be read`);
  if (byState.partial) problems.push(`${byState.partial} only partly indexed`);
  if (byState.processing) problems.push(`${byState.processing} still processing`);
  if (byState.skipped) problems.push(`${byState.skipped} skipped`);

  return `${searchable} of ${total} files are searchable: ${problems.join(", ")}.`;
}

/** Bytes as something a person reads. */
export function formatBytes(bytes: number | null): string | null {
  if (!bytes || bytes < 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let n = bytes / 1024;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
}
