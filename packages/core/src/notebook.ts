/**
 * Jupyter notebooks, reduced to the text worth indexing.
 *
 * An .ipynb is JSON around three kinds of cell. The markdown and code cells
 * are the professor's teaching; the outputs are whatever the kernel printed
 * the last time someone ran it, which is frequently megabytes of dataframe
 * dumps and base64 plots that would bury the actual lesson in the index.
 * Cells in, outputs out.
 *
 * Pure and dependency-free so the offline suite can hold it to its contract:
 * a malformed notebook degrades to its raw text rather than throwing, because
 * a file that fails to parse as JSON may still be readable as text and an
 * exception here would mark it failed instead.
 */

interface NotebookCell {
  cell_type?: string;
  source?: string | string[];
}

const joinSource = (source: string | string[] | undefined): string =>
  Array.isArray(source) ? source.join("") : (source ?? "");

export function extractNotebookText(raw: string): string {
  let parsed: { cells?: NotebookCell[] };
  try {
    parsed = JSON.parse(raw) as { cells?: NotebookCell[] };
  } catch {
    return raw;
  }
  if (!Array.isArray(parsed.cells)) return raw;

  const blocks: string[] = [];
  for (const cell of parsed.cells) {
    const text = joinSource(cell.source).trim();
    if (!text) continue;
    if (cell.cell_type === "markdown") {
      blocks.push(text);
    } else if (cell.cell_type === "code") {
      // Fenced, so a chunk of it still reads as code once it is a passage in
      // a search result rather than a cell in a notebook.
      blocks.push("```\n" + text + "\n```");
    }
    // raw cells and anything unrecognised are dropped: they are metadata or
    // renderer directives, not teaching.
  }
  return blocks.join("\n\n") || raw;
}
