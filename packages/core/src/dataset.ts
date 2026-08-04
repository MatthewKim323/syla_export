/**
 * What a dataset is, without reading the dataset.
 *
 * `plans.ts` refuses to ingest csv files, and that decision is right: one real
 * statistics course ships 1080MB of them, a single file accounts for 659MB, and
 * embedding survey rows teaches a course brain nothing. The meaning lives in
 * the lecture that discusses the data.
 *
 * But refusing to ingest them turned into pretending they do not exist, and on
 * that same course fourteen of fifty files are datasets. A student asking "what
 * columns are in the titanic data" or "which variable is the outcome" is asking
 * a course question, and Syla was silent.
 *
 * The resolution is that a dataset's *shape* is small and its *contents* are
 * not. Columns, types, and a few example values fit in a paragraph and answer
 * most of what anyone asks about a dataset they have been handed. So the
 * extension reads the first few tens of kilobytes and stops, and this turns
 * that into a description. 768KB read instead of 1080MB, and no row is ever
 * embedded.
 *
 * Everything here is derived from a truncated head, so every number that cannot
 * be known exactly is reported as an estimate and labelled as one. A confident
 * wrong row count is worse than an honest approximate one.
 */

export type ColumnType =
  | "integer"
  | "number"
  | "date"
  | "boolean"
  | "categorical"
  | "text"
  | "empty";

export interface DatasetColumn {
  name: string;
  type: ColumnType;
  /** Distinct example values, in the order first seen. */
  samples: string[];
  /** Every value seen, when the column is categorical and the set is small. */
  categories?: string[];
  /** Share of sampled rows where this column was blank. */
  missingRate: number;
}

export interface DatasetProfile {
  delimiter: "," | "\t" | ";" | "|";
  columns: DatasetColumn[];
  /** Rows actually parsed from the head, excluding the header. */
  rowsSampled: number;
  /** Extrapolated from file size. Null when the whole file was read. */
  estimatedRows: number | null;
  /** True when the head was cut short, which is the normal case. */
  truncated: boolean;
}

/** How many distinct values a column can hold and still be a category rather than free text. */
const MAX_CATEGORIES = 12;

/** Values examined per column. Beyond this the type is not going to change. */
const SAMPLE_ROWS = 200;

/** Distinct examples worth showing for a non-categorical column. */
const SHOW_SAMPLES = 3;

const CANDIDATE_DELIMITERS: DatasetProfile["delimiter"][] = [",", "\t", ";", "|"];

/**
 * Split one delimited line, respecting quotes.
 *
 * Written out rather than pulled in, because a csv parser is a dependency with
 * a surface far larger than this needs and the only hard part is that a quoted
 * field may contain the delimiter. Doubled quotes inside a quoted field are the
 * escape, per RFC 4180.
 */
export function splitDelimited(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      out.push(field.trim());
      field = "";
    } else {
      field += ch;
    }
  }
  out.push(field.trim());
  return out;
}

/**
 * Pick the delimiter by which one splits the file most consistently.
 *
 * Counting occurrences alone picks the wrong character often: prose columns are
 * full of commas, and a semicolon-delimited file with a free-text field can
 * carry more commas than semicolons. Consistency across lines is the signal,
 * because a real delimiter produces the same field count on every row.
 */
export function detectDelimiter(lines: string[]): DatasetProfile["delimiter"] {
  let best: DatasetProfile["delimiter"] = ",";
  let bestScore = -1;

  for (const d of CANDIDATE_DELIMITERS) {
    const counts = lines.slice(0, 20).map((l) => splitDelimited(l, d).length);
    if (!counts.length) continue;
    const first = counts[0] ?? 1;
    if (first < 2) continue;
    const consistent = counts.filter((c) => c === first).length / counts.length;
    // Field count breaks ties: two delimiters that both split perfectly means
    // the one producing more columns is the real one.
    const score = consistent * 100 + first;
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

const INTEGER = /^-?\d+$/;
const NUMBER = /^-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;
const BOOLEAN = /^(true|false|yes|no|t|f|y|n|0|1)$/i;
const DATE =
  /^(\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?)?|\d{1,2}\/\d{1,2}\/\d{2,4})$/;

function inferType(values: string[]): ColumnType {
  const present = values.filter((v) => v !== "" && v.toLowerCase() !== "na" && v.toLowerCase() !== "null");
  if (!present.length) return "empty";

  const distinct = new Set(present);

  // Order matters. Booleans are checked before integers because 0 and 1 satisfy
  // both, and a column holding only those two is far more useful described as a
  // flag than as a number.
  if (distinct.size <= 2 && present.every((v) => BOOLEAN.test(v))) return "boolean";
  if (present.every((v) => INTEGER.test(v))) return "integer";
  if (present.every((v) => NUMBER.test(v))) return "number";
  if (present.every((v) => DATE.test(v))) return "date";

  // Categorical is a claim about the whole column, so it needs enough rows to
  // be worth making. Twelve distinct values across fifteen rows is just a small
  // sample, not a set of categories.
  if (distinct.size <= MAX_CATEGORIES && present.length >= distinct.size * 3) {
    return "categorical";
  }
  return "text";
}

export function profileDataset(input: {
  head: string;
  /** Full file size, so rows can be extrapolated. Null when unknown. */
  byteSize: number | null;
  /** True when `head` is a prefix rather than the whole file. */
  truncated: boolean;
}): DatasetProfile | null {
  const lines = input.head
    .replace(/\r\n/g, "\n")
    .split("\n")
    // A truncated read almost always ends mid-row, and a half row would give
    // every column a wrong sample value.
    .slice(0, -1)
    .filter((l) => l.trim().length > 0);

  if (lines.length < 2) return null;

  const delimiter = detectDelimiter(lines);
  const header = splitDelimited(lines[0] ?? "", delimiter);
  if (header.length < 2) return null;

  const dataLines = lines.slice(1, SAMPLE_ROWS + 1);
  const rows = dataLines.map((l) => splitDelimited(l, delimiter));

  const columns: DatasetColumn[] = header.map((rawName, i) => {
    const name = rawName || `column ${i + 1}`;
    const values = rows.map((r) => r[i] ?? "");
    const type = inferType(values);
    const present = values.filter((v) => v !== "");
    const distinct = [...new Set(present)];

    return {
      name,
      type,
      samples: distinct.slice(0, SHOW_SAMPLES),
      ...(type === "categorical" ? { categories: distinct } : {}),
      missingRate: values.length
        ? Number(((values.length - present.length) / values.length).toFixed(3))
        : 0,
    };
  });

  // Extrapolated from the average sampled row, which is the only basis
  // available. Reported as an estimate everywhere it is shown.
  let estimatedRows: number | null = null;
  if (input.truncated && input.byteSize && rows.length) {
    const headerBytes = (lines[0]?.length ?? 0) + 1;
    const sampledBytes = dataLines.reduce((n, l) => n + l.length + 1, 0);
    const avgRow = sampledBytes / dataLines.length;
    if (avgRow > 0) {
      estimatedRows = Math.max(rows.length, Math.round((input.byteSize - headerBytes) / avgRow));
    }
  }

  return {
    delimiter,
    columns,
    rowsSampled: rows.length,
    estimatedRows,
    truncated: input.truncated,
  };
}

const DELIMITER_NAME: Record<DatasetProfile["delimiter"], string> = {
  ",": "comma-separated",
  "\t": "tab-separated",
  ";": "semicolon-separated",
  "|": "pipe-separated",
};

/**
 * The text that gets indexed.
 *
 * Written as prose rather than as a table because it is going to be embedded
 * and then read aloud by an assistant. "A column called age holding whole
 * numbers" retrieves and reads better than a pipe-delimited grid, and the
 * column names still appear verbatim for keyword search.
 */
export function describeDataset(title: string, profile: DatasetProfile): string {
  const parts: string[] = [];

  const size = profile.estimatedRows
    ? `roughly ${profile.estimatedRows.toLocaleString()} rows`
    : `${profile.rowsSampled.toLocaleString()} rows`;

  parts.push(
    `${title} is a ${DELIMITER_NAME[profile.delimiter]} dataset with ` +
      `${profile.columns.length} columns and ${size}.`
  );

  if (profile.truncated) {
    parts.push(
      `Syla read the beginning of this file rather than all of it, so the ` +
        `column descriptions below are based on the first ${profile.rowsSampled} rows and the ` +
        `row count is an estimate from the file size.`
    );
  }

  parts.push(`Columns: ${profile.columns.map((c) => c.name).join(", ")}.`);

  for (const c of profile.columns) {
    const bits: string[] = [];
    if (c.categories?.length) {
      bits.push(`one of ${c.categories.map((v) => `"${v}"`).join(", ")}`);
    } else if (c.type === "empty") {
      bits.push("empty in every sampled row");
    } else {
      bits.push(describeType(c.type));
      if (c.samples.length) {
        bits.push(`for example ${c.samples.map((v) => `"${v}"`).join(", ")}`);
      }
    }
    if (c.missingRate >= 0.05) {
      bits.push(`missing in about ${Math.round(c.missingRate * 100)}% of sampled rows`);
    }
    parts.push(`${c.name}: ${bits.join(", ")}.`);
  }

  // Said plainly so an assistant does not offer to compute a mean it cannot
  // compute. Syla holds the shape of this file and none of its values.
  parts.push(
    `Syla has indexed the structure of this dataset but not its contents, so it ` +
      `can describe the columns and cannot compute statistics from the rows. ` +
      `The file itself is available in Canvas.`
  );

  return parts.join("\n");
}

function describeType(type: ColumnType): string {
  switch (type) {
    case "integer":
      return "whole numbers";
    case "number":
      return "decimal numbers";
    case "date":
      return "dates";
    case "boolean":
      return "a true or false flag";
    case "categorical":
      return "a small set of repeated values";
    case "text":
      return "free text";
    case "empty":
      return "empty";
  }
}

/** Mime types this profiler understands. Binary spreadsheets are not among them. */
export function isDelimitedDataset(mime: string | null, title: string): boolean {
  if (mime && /^text\/(csv|tab-separated-values)$/.test(mime)) return true;
  return /\.(csv|tsv)$/i.test(title);
}
