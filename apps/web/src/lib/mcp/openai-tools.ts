import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { retrieve } from "@/lib/retrieval";
import { recordStudySignalAsync } from "@/lib/study";
import { recordRetrievalAsync } from "@/lib/capture";
import { currentCourseIds } from "@/lib/academic";
import type { ToolContext } from "@/lib/mcp/tools";

/**
 * The `search` and `fetch` pair ChatGPT expects.
 *
 * OpenAI defines a fixed contract for these two names, and meeting it is what
 * makes Syla usable as a company-knowledge source rather than only as a
 * hand-invoked connector. The shape is not ours to choose:
 *
 *   search -> { results: [{ id, title, url }] }
 *   fetch  -> { id, title, text, url, metadata }
 *
 * `url` is load-bearing. ChatGPT only builds citation metadata when it is a
 * non-empty string, so a passage without a resolvable Canvas link degrades from
 * a cited source to anonymous tool output. That is the whole product promise,
 * so every result carries one.
 *
 * These coexist with Syla's own richer tools. The native ones express the
 * structured-versus-semantic split that keeps deadlines out of the vector
 * index; these two exist because ChatGPT will not treat a server as a knowledge
 * source without them.
 */

/** A response that must be emitted verbatim, not wrapped in Syla's framing. */
export interface StructuredToolResult {
  __structured: true;
  structuredContent: Record<string, unknown>;
}

const structured = (content: Record<string, unknown>): StructuredToolResult => ({
  __structured: true,
  structuredContent: content,
});

export function isStructured(value: unknown): value is StructuredToolResult {
  return typeof value === "object" && value !== null && "__structured" in value;
}

/** Canvas link for a chunk, falling back to the course so a citation always resolves. */
function citationUrl(sourceUrl: string | null, courseUrl: string | null): string {
  return sourceUrl ?? courseUrl ?? "";
}

export const OPENAI_TOOLS = [
  {
    name: "search",
    title: "Search course documents",
    description:
      "Search the student's connected course material: lecture slides, readings, announcements, syllabi, and assignment instructions. Returns matching passages with a stable id, a title naming the file and page, and a link back to Canvas. Call fetch with an id to read the full document, or view_page with an id and page number to see a page's actual rendered image when a passage references a figure, graph, or diagram.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "The topic to look for, as a short phrase: 'ridge regression', " +
            "'substitution effect', 'grading policy'. Not the student's whole " +
            "message. Conversational text drags the search toward whatever " +
            "shares its incidental words, which is usually syllabus and " +
            "announcement boilerplate rather than the subject being asked about.",
        },
      },
      required: ["query"],
    },
    outputSchema: {
      type: "object",
      properties: {
        results: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              url: { type: "string" },
            },
            required: ["id", "title", "url"],
          },
        },
      },
      required: ["results"],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async handler(args: Record<string, unknown>, { userId }: ToolContext) {
      // ChatGPT reaches for this tool far more than the named one, so if it
      // ignored the panel then selecting a class would have almost no effect in
      // the client the panel actually lives in. The search tool takes no course
      // argument, so the student's selection is the only scope available.
      const admin0 = createAdminClient();
      const { data: active } = await admin0
        .from("users")
        .select("active_course_id")
        .eq("id", userId)
        .maybeSingle();
      const scoped = (active?.active_course_id as string | null) ?? null;

      const query = String(args.query ?? "");
      const defaultScope = scoped
        ? [scoped]
        : await currentCourseIds(createAdminClient(), userId);
      const result = await retrieve({
        userId,
        query,
        courseIds: defaultScope,
        limit: 10,
      });

      recordStudySignalAsync({
        userId,
        courseId: scoped,
        query,
        embedding: result.queryEmbedding,
        tool: "search",
        resultCount: result.passages.length,
        topScore: result.debug.topCosine ?? null,
      });

      recordRetrievalAsync({
        userId,
        query,
        courseIds: defaultScope,
        passages: result.passages,
        debug: result.debug,
      });

      const admin = createAdminClient();
      const { data: courses } = await admin
        .from("courses")
        .select("code, canvas_url")
        .eq("user_id", userId);
      const courseUrl = new Map(
        (courses ?? []).map((c) => [c.code as string, c.canvas_url as string | null])
      );

      // One result per document, not per chunk. ChatGPT's contract is
      // document-oriented: an id is what fetch resolves, so repeating an
      // artifact across results collides citations and makes fetch redundant.
      // Passages arrive ranked, so the first occurrence is the best one.
      const seen = new Set<string>();
      const byDocument = result.passages.filter((p) => {
        if (seen.has(p.citation.artifactId)) return false;
        seen.add(p.citation.artifactId);
        return true;
      });

      return structured({
        results: byDocument.map((p) => {
          const page = p.citation.page ? ` (p${p.citation.page})` : "";
          return {
            // The artifact uuid, so fetch is a direct lookup. An earlier version
            // encoded the title and resolved by name, which collides whenever
            // two courses ship a file called "Syllabus.pdf".
            id: p.citation.artifactId,
            title: `${p.citation.course} — ${p.citation.artifact}${page}`,
            url: citationUrl(p.citation.url, courseUrl.get(p.citation.course) ?? null),
            // Not in OpenAI's required set, but harmless and it lets ChatGPT
            // answer without a second round trip for short passages.
            snippet: p.text.slice(0, 600),
          };
        }),
      });
    },
  },

  {
    name: "fetch",
    title: "Read a course document",
    description:
      "Read the full text of a course document returned by search. Pass the id exactly as search provided it. Text extraction loses figures and graphs; if the document references something visual you need to see, call view_page with the same id and the page number.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "The id from a search result." },
      },
      required: ["id"],
    },
    outputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        title: { type: "string" },
        text: { type: "string" },
        url: { type: "string" },
        metadata: { type: "object" },
      },
      required: ["id", "title", "text", "url"],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async handler(args: Record<string, unknown>, { userId }: ToolContext) {
      const id = String(args.id ?? "");

      const admin = createAdminClient();
      // Scoped by user_id as well as id: the id came from a model, and an
      // artifact uuid guessed or carried over from another session must not
      // resolve into someone else's course.
      const { data: artifact } = /^[0-9a-f-]{36}$/i.test(id)
        ? await admin
            .from("artifacts")
            .select("id, title, source_url, kind, effective_date, page_count, courses(code, canvas_url)")
            .eq("user_id", userId)
            .eq("id", id)
            .maybeSingle()
        : { data: null };

      if (!artifact) {
        return structured({
          id,
          title: "Unknown document",
          text: "Syla could not find this document. It may have been removed from the course, or the id may be stale. Run search again.",
          url: "",
        });
      }

      // Reassembled in page order, with the breadcrumb headers stripped: they
      // exist to help a chunk get found, and repeating them in full document
      // text is noise.
      const { data: chunks } = await admin
        .from("chunks")
        .select("text, page, ordinal")
        .eq("user_id", userId)
        .eq("artifact_id", artifact.id)
        .order("ordinal");

      const text = (chunks ?? [])
        .map((c) => {
          const split = c.text.indexOf("\n\n");
          const body = split > 0 && split < 200 ? c.text.slice(split + 2) : c.text;
          return c.page ? `[page ${c.page}]\n${body}` : body;
        })
        .join("\n\n");

      const embedded = artifact.courses as unknown;
      const course = Array.isArray(embedded)
        ? (embedded[0] as { code?: string; canvas_url?: string } | undefined)
        : (embedded as { code?: string; canvas_url?: string } | null);

      return structured({
        id,
        title: `${course?.code ?? ""} — ${artifact.title}`,
        text: text || "This document has no extracted text. It may be a scanned PDF awaiting OCR.",
        url: citationUrl(artifact.source_url, course?.canvas_url ?? null),
        metadata: {
          course: course?.code ?? null,
          kind: artifact.kind,
          pages: artifact.page_count,
          date: artifact.effective_date,
        },
      });
    },
  },
];
