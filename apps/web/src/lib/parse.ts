import "server-only";
import { reconstructPage, type GlyphItem , TEXTUAL_FILE_PATTERN, extractNotebookText } from "@syla/core";
import type { SourcePage } from "@syla/core";

/**
 * Document parsing.
 *
 * Page structure is preserved rather than flattened, because the page number is
 * what makes a chunk citable. "According to Lecture 7, slide 18" is the product;
 * a wall of text with no page is a downgrade no matter how good retrieval is.
 */

export interface ParseResult {
  pages: SourcePage[];
  pageCount: number;
  /**
   * True when the document has no extractable text layer, which almost always
   * means scanned images. These are the only files worth paying OCR for, and
   * knowing which they are is what keeps that bill selective.
   */
  needsOcr: boolean;
}

/**
 * A leading short line on a slide is nearly always its title. Not clever, but
 * it populates `section` on chunks and lands in weight-A of the tsvector, which
 * is where it earns its keep.
 */
function inferHeading(text: string): string | null {
  const first = text.trim().split("\n")[0]?.trim();
  if (!first) return null;
  if (first.length > 80) return null;
  if (first.split(/\s+/).length > 12) return null;
  return first;
}

export async function parsePdf(bytes: Uint8Array): Promise<ParseResult> {
  // Imported lazily: pdf.js pulls in a large amount of code and most ingest
  // requests never touch a PDF.
  const { getDocumentProxy } = await import("unpdf");

  const pdf = await getDocumentProxy(bytes);
  const totalPages: number = pdf.numPages;

  const pages: SourcePage[] = [];
  let extractedChars = 0;

  for (let n = 1; n <= totalPages; n++) {
    let raw = "";
    try {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();

      // Reconstructed from glyph positions rather than read off the string
      // layer. A PDF has no notion of an exponent: K^(1/4) is only an exponent
      // because the 1 and 4 are smaller and higher, and an extractor that reads
      // strings alone turns a real lecture's production function into
      // "Y= K T1 4L T1 2". See packages/core/src/mathtext.ts.
      const items: GlyphItem[] = (content.items as unknown[])
        .map((raw) => raw as { str?: string; transform?: number[]; width?: number })
        .filter((i) => typeof i.str === "string" && i.transform)
        .map((i) => {
          const t = i.transform!;
          return {
            str: i.str!,
            x: t[4],
            y: t[5],
            // Length of the text matrix's vertical basis vector, which is the
            // rendered size whether or not the page is rotated or scaled.
            size: Math.hypot(t[2], t[3]),
            // Needed to tell a word gap from letter kerning: most PDFs write no
            // spaces and let the coordinates do the spacing.
            width: i.width ?? 0,
          };
        });

      raw = reconstructPage(items);
    } catch {
      // One unreadable page must not lose the rest of the document.
      raw = "";
    }

    const clean = raw
      .replace(/\uFFFD/g, "")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    extractedChars += clean.length;
    // Skip near-empty pages. A section divider slide contributes noise to
    // retrieval and costs an embedding.
    if (clean.length < 20) continue;

    pages.push({ page: n, text: clean, heading: inferHeading(clean) });
  }

  // Well under a tweet's worth of text per page means there is no text layer.
  const needsOcr = totalPages > 0 && extractedChars / totalPages < 40;

  return { pages, pageCount: totalPages, needsOcr };
}

export function parsePlainText(content: string): ParseResult {
  const clean = content.replace(/\r\n/g, "\n").trim();
  return {
    pages: clean ? [{ page: null, text: clean, heading: inferHeading(clean) }] : [],
    pageCount: 1,
    needsOcr: false,
  };
}

export async function parseArtifact(
  bytes: Uint8Array,
  mime: string | null,
  title?: string | null
): Promise<ParseResult> {
  if (mime === "application/pdf") return parsePdf(bytes);
  if (mime?.startsWith("text/")) {
    return parsePlainText(new TextDecoder().decode(bytes));
  }

  /*
   * Text by name. Canvas serves .Rmd, .R, .ipynb and their relatives as
   * application/octet-stream, and the mime-only dispatch above threw
   * "unsupported" at exactly the files a lab course lives in. The filename is
   * the honest signal, the same rule ingestion admits them under. Notebooks
   * are reduced to their cells first: outputs are kernel noise, not teaching.
   */
  if (title && TEXTUAL_FILE_PATTERN.test(title.trim())) {
    const text = new TextDecoder().decode(bytes);
    if (/\.ipynb$/i.test(title.trim())) {
      return parsePlainText(extractNotebookText(text));
    }
    return parsePlainText(text);
  }

  throw new Error(`unsupported mime: ${mime ?? "unknown"}`);
}
