import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { PDFDocument } from "pdf-lib";
import { LectureNote, invalidCitations, noteWordCount } from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { NOTE_JSON_SCHEMA } from "./schema";
import {
  buildUserPrompt,
  pagesNeedingVision,
  NOTE_SYSTEM,
  type CourseContext,
  type DeckPage,
} from "./prompt";

/**
 * Turn one slide deck into one lecture note.
 *
 * Text-first. The whole deck goes in as extracted text, and only the pages the
 * text layer cannot represent are additionally attached as a PDF subset. See
 * `prompt.ts` for the measurement behind that: a slide page is ~112 tokens of
 * text and ~4,784 as an image, so sending the whole deck as a document pays
 * roughly 40x for what the text layer gives up free.
 */

/**
 * Per-million token prices, by model.
 *
 * Here rather than looked up so a cost recorded on a note is reproducible: a
 * price change should not silently rewrite what last month's notes appear to
 * have cost. Update deliberately.
 */
const PRICING: Record<string, { in: number; out: number; cachedIn: number }> = {
  "claude-haiku-4-5": { in: 1, out: 5, cachedIn: 0.1 },
  "claude-sonnet-5": { in: 3, out: 15, cachedIn: 0.3 },
  "claude-opus-5": { in: 5, out: 25, cachedIn: 0.5 },
};

/**
 * Default model.
 *
 * Haiku until the output has been read and compared. Wrong-but-cheap is
 * recoverable; expensive-and-unread is not, and at roughly three cents a
 * lecture a whole semester costs about a dollar to evaluate. Moving up is a
 * one-line change once the bake-off says it is worth it.
 */
export const DEFAULT_NOTE_MODEL = "claude-haiku-4-5";

export interface GenerationResult {
  note: LectureNote;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** Pages sent as images because their text could not be trusted. */
  visionPages: number[];
  /** Cited pages outside the deck. Non-empty means the note is degraded. */
  badCitations: number[];
  words: number;
  ms: number;
}

export function notesConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

let client: Anthropic | null = null;
function anthropic(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY is not set");
  }
  client ??= new Anthropic();
  return client;
}

/**
 * Extract just the pages worth looking at, as a small PDF.
 *
 * pdf-lib is pure JavaScript, so this runs on Vercel with no canvas binding
 * and no native dependency. Rasterising ourselves at a lower resolution would
 * cut the vision slice further, but it needs a native renderer, and this is
 * the version that ships today.
 */
async function subsetPdf(full: Uint8Array, pages: number[]): Promise<string | null> {
  if (!pages.length) return null;
  try {
    const src = await PDFDocument.load(full, { ignoreEncryption: true });
    const out = await PDFDocument.create();
    // pdf-lib is zero-indexed; our pages are one-indexed the way a student
    // reads them, and the citation chips depend on that staying true.
    const indices = pages.map((p) => p - 1).filter((i) => i >= 0 && i < src.getPageCount());
    if (!indices.length) return null;
    const copied = await out.copyPages(src, indices);
    copied.forEach((p) => out.addPage(p));
    return Buffer.from(await out.save()).toString("base64");
  } catch {
    // A deck we cannot subset is still a deck we can read as text. Losing the
    // vision pass degrades the note; failing the whole generation wastes the
    // text pass we already have.
    return null;
  }
}

export interface DeckInput {
  artifactId: string;
  courseId: string;
  userId: string;
}

/**
 * Assemble everything the model sees, then call once.
 *
 * Runs on the admin client because generation happens from a job as well as a
 * request, so `userId` is filtered explicitly on every read. That filter is
 * the isolation here, exactly as it is everywhere else the service role is
 * used.
 */
export async function generateNote(
  input: DeckInput,
  opts: { model?: string } = {}
): Promise<GenerationResult> {
  const started = Date.now();
  const model = opts.model ?? DEFAULT_NOTE_MODEL;
  const db = createAdminClient();

  const { data: artifact } = await db
    .from("artifacts")
    .select("id, title, page_count, blob_key, kind, parse_status")
    .eq("id", input.artifactId)
    .eq("user_id", input.userId)
    .single();
  if (!artifact) throw new Error("deck not found");
  if (artifact.parse_status !== "parsed") throw new Error(`deck is ${artifact.parse_status}`);

  const pageCount = artifact.page_count ?? 0;
  // A five-page "deck" is a syllabus or a problem sheet that the classifier
  // called slides. Notes on one are strange, and cheap to refuse.
  if (pageCount < 5) throw new Error(`deck has only ${pageCount} pages`);

  const [{ data: course }, { data: chunks }, { data: siblings }] = await Promise.all([
    db.from("courses").select("code, name, professor, term").eq("id", input.courseId).single(),
    db
      .from("chunks")
      .select("page, text, math_score")
      .eq("artifact_id", input.artifactId)
      .order("ordinal"),
    db
      .from("artifacts")
      .select("title")
      .eq("course_id", input.courseId)
      .eq("kind", "slides")
      .neq("id", input.artifactId)
      .limit(6),
  ]);

  // One entry per page. Chunks can split a page, so text is joined rather than
  // last-write-wins, which would silently drop half of a dense slide.
  const byPage = new Map<number, { text: string[]; math: number }>();
  for (const c of chunks ?? []) {
    if (c.page == null) continue;
    const slot = byPage.get(c.page) ?? { text: [], math: 0 };
    // The breadcrumb header is prepended at chunk time for retrieval. It is
    // noise here, because the model already has the course context.
    const body = c.text.includes("\n\n") ? c.text.slice(c.text.indexOf("\n\n") + 2) : c.text;
    slot.text.push(body.trim());
    slot.math = Math.max(slot.math, c.math_score ?? 0);
    byPage.set(c.page, slot);
  }

  const pages: DeckPage[] = [...byPage.entries()]
    .map(([page, v]) => ({ page, text: v.text.join("\n"), mathScore: v.math }))
    .sort((a, b) => a.page - b.page);
  if (!pages.length) throw new Error("deck has no extracted text");

  const visionPages = pagesNeedingVision(pages, pageCount);

  let pdfBase64: string | null = null;
  if (visionPages.length && artifact.blob_key) {
    const { data: file } = await db.storage.from("artifacts").download(artifact.blob_key);
    if (file) {
      pdfBase64 = await subsetPdf(new Uint8Array(await file.arrayBuffer()), visionPages);
    }
  }

  const ctx: CourseContext = {
    code: course?.code ?? null,
    name: course?.name ?? "",
    professor: course?.professor ?? null,
    term: course?.term ?? null,
    deckTitle: artifact.title,
    pageCount,
    neighbours: (siblings ?? []).map((s) => s.title),
  };

  const content: Anthropic.ContentBlockParam[] = [];
  if (pdfBase64) {
    // Document before text: the model should have the pages in hand before it
    // reads the instruction about them.
    content.push({
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: pdfBase64 },
    });
  }
  content.push({ type: "text", text: buildUserPrompt(ctx, pages, visionPages) });

  const response = await anthropic().messages.create({
    model,
    max_tokens: 16000,
    system: [
      {
        type: "text",
        text: NOTE_SYSTEM,
        // Identical on every call, and the largest fixed block in the request.
        cache_control: { type: "ephemeral" },
      },
    ],
    output_config: { format: { type: "json_schema", schema: NOTE_JSON_SCHEMA } },
    messages: [{ role: "user", content }],
  });

  if (response.stop_reason === "max_tokens") {
    throw new Error("note was truncated: raise max_tokens or shorten the target");
  }

  const text = response.content.find((b) => b.type === "text");
  if (!text || text.type !== "text") throw new Error("model returned no text block");

  const note = LectureNote.parse(JSON.parse(text.text));
  const badCitations = invalidCitations(note, pageCount);

  const usage = response.usage;
  const price = PRICING[model] ?? PRICING[DEFAULT_NOTE_MODEL]!;
  const cachedIn = usage.cache_read_input_tokens ?? 0;
  const freshIn = usage.input_tokens + (usage.cache_creation_input_tokens ?? 0);
  const costUsd =
    (freshIn * price.in) / 1_000_000 +
    (cachedIn * price.cachedIn) / 1_000_000 +
    (usage.output_tokens * price.out) / 1_000_000;

  return {
    note,
    model,
    inputTokens: freshIn + cachedIn,
    outputTokens: usage.output_tokens,
    costUsd,
    visionPages,
    badCitations,
    words: noteWordCount(note),
    ms: Date.now() - started,
  };
}
