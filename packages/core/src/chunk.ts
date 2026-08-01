/**
 * Chunking.
 *
 * Recursive delimiter splitting: paragraph, then line, then sentence, then
 * clause, then word. Adjacent fragments are greedily merged back up to a
 * ceiling, then a sentence-aware overlap is applied so a chunk never begins
 * mid-clause.
 *
 * Two rules are specific to academic material and are the reason this is not a
 * generic splitter:
 *
 *   1. Never chunk across a page boundary. A chunk spanning slides 17 and 18
 *      cannot be cited as either, and an uncitable chunk is worse than no chunk.
 *      Citability outranks size uniformity, so a short slide becomes a short
 *      chunk and that is fine.
 *
 *   2. Every chunk carries a breadcrumb header, prepended before embedding:
 *        [ECON 10A] Lecture 7 - Elasticity  p18  (Price Elasticity of Demand)
 *      The header lands in the embedding and in weight-A of the tsvector, so a
 *      query like "elasticity lecture" matches even when the slide body never
 *      repeats the word. Cheapest available approximation of contextual
 *      retrieval.
 */

export const CHUNK_TARGET_WORDS = 300;
export const CHUNK_OVERLAP_WORDS = 50;
export const CHUNK_MAX_WORDS = 450;

/** Bump to force a re-chunk on upgrade even when the source has not changed. */
export const CHUNKER_VERSION = 1;

const DELIMITERS: string[][] = [
  ["\n\n"],
  ["\n"],
  [". ", "! ", "? ", ".\n", "!\n", "?\n"],
  ["; ", ": ", ", "],
  [], // words
];

const words = (text: string): string[] => text.split(/\s+/).filter(Boolean);
const wordCount = (text: string): number => words(text).length;

/** Split at one delimiter level, keeping delimiters attached to the preceding piece. */
function splitAtLevel(text: string, level: number): string[] {
  const delimiters = DELIMITERS[level];
  if (!delimiters || delimiters.length === 0) return words(text);

  let pieces: string[] = [text];
  for (const delimiter of delimiters) {
    const next: string[] = [];
    for (const piece of pieces) {
      const parts = piece.split(delimiter);
      parts.forEach((part, i) => {
        // Reattach so the non-overlapping text reassembles to the original.
        next.push(i < parts.length - 1 ? part + delimiter : part);
      });
    }
    pieces = next;
  }
  return pieces.filter((p) => p.trim().length > 0);
}

function recursiveSplit(text: string, level: number): string[] {
  if (wordCount(text) <= CHUNK_TARGET_WORDS) return [text];
  if (level >= DELIMITERS.length) return [text];

  const pieces = splitAtLevel(text, level);
  if (pieces.length <= 1) return recursiveSplit(text, level + 1);

  const out: string[] = [];
  for (const piece of pieces) {
    if (wordCount(piece) > CHUNK_TARGET_WORDS) out.push(...recursiveSplit(piece, level + 1));
    else out.push(piece);
  }
  return out;
}

/** Merge adjacent fragments while they fit, so we do not emit a chunk per sentence. */
function greedyMerge(pieces: string[]): string[] {
  const out: string[] = [];
  let current = "";

  for (const piece of pieces) {
    const candidate = current ? `${current}${piece}` : piece;
    if (current && wordCount(candidate) > CHUNK_MAX_WORDS) {
      out.push(current.trim());
      current = piece;
    } else {
      current = candidate;
    }
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

/**
 * Trailing context for the next chunk. Prefers to start after a sentence
 * boundary so the overlap reads as prose rather than a severed clause.
 */
function trailingContext(text: string): string {
  const w = words(text);
  const tail = w.slice(-CHUNK_OVERLAP_WORDS).join(" ");
  const boundary = tail.search(/[.!?]\s/);
  if (boundary !== -1 && boundary < tail.length / 2) {
    return tail.slice(boundary + 2);
  }
  return tail;
}

function applyOverlap(chunks: string[]): string[] {
  if (chunks.length <= 1) return chunks;
  return chunks.map((chunk, i) => {
    if (i === 0) return chunk;
    const previous = chunks[i - 1];
    if (!previous) return chunk;
    const context = trailingContext(previous);
    return context ? `${context} ${chunk}` : chunk;
  });
}

/** Split one continuous block of text. Callers handle page boundaries. */
export function chunkText(text: string): string[] {
  const clean = text.replace(/\r\n/g, "\n").trim();
  if (!clean) return [];
  if (wordCount(clean) <= CHUNK_TARGET_WORDS) return [clean];
  return applyOverlap(greedyMerge(recursiveSplit(clean, 0)));
}

// ---------------------------------------------------------------------------

export interface SourcePage {
  /** 1-indexed. Null for sources with no pagination, such as an announcement. */
  page: number | null;
  text: string;
  /** Nearest heading, when the parser can determine one. */
  heading?: string | null;
}

export interface BuiltChunk {
  ordinal: number;
  /** Breadcrumb header plus body. This is what gets embedded. */
  text: string;
  page: number | null;
  section: string | null;
  wordCount: number;
}

export interface BreadcrumbContext {
  courseCode: string | null;
  artifactTitle: string;
}

export function buildBreadcrumb(
  ctx: BreadcrumbContext,
  page: number | null,
  heading: string | null
): string {
  const parts = [
    ctx.courseCode ? `[${ctx.courseCode}]` : null,
    ctx.artifactTitle,
    page !== null ? `p${page}` : null,
    heading ? `(${heading})` : null,
  ].filter(Boolean);
  return parts.join(" ");
}

/**
 * Turn parsed pages into citable chunks.
 *
 * Chunking happens within a page, never across one, so every chunk can name the
 * page it came from.
 */
export function buildChunks(pages: SourcePage[], ctx: BreadcrumbContext): BuiltChunk[] {
  const out: BuiltChunk[] = [];
  let ordinal = 0;

  for (const page of pages) {
    const heading = page.heading ?? null;
    for (const body of chunkText(page.text)) {
      const breadcrumb = buildBreadcrumb(ctx, page.page, heading);
      out.push({
        ordinal: ordinal++,
        text: `${breadcrumb}\n\n${body}`,
        page: page.page,
        section: heading,
        wordCount: wordCount(body),
      });
    }
  }

  return out;
}

/** Rough token estimate for cost accounting. Not a tokenizer. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
