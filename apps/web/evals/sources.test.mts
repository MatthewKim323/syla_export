/**
 * Source browser tests.
 *
 * The screen exists to answer "is my stuff actually in there", so the only
 * thing that matters is that it never answers that question optimistically.
 * These assert the two ways it could lie: calling something searchable that
 * cannot be found, and calling something broken that is fine.
 */
import { summarizeSources, formatBytes, type SourceRow } from "@syla/core";

let fail = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

let n = 0;
const row = (o: Partial<SourceRow> = {}): SourceRow => ({
  artifactId: `a${n++}`,
  title: "Lecture 1.pdf",
  kind: "slides",
  pageCount: 20,
  byteSize: 1_200_000,
  mime: "application/pdf",
  sourceUrl: null,
  ingestedAt: "2026-04-01T00:00:00Z",
  chunks: 30,
  embedded: 30,
  parseStatus: "parsed",
  parseError: null,
  ...o,
});

// --- 1. searchability is derived, not read off the status column ------------
// Both of these are real states in the live corpus and the status column is
// wrong about both.
const derived = summarizeSources([
  // Marked pending, but embedded and therefore findable right now.
  row({ title: "Late Lecture.pdf", parseStatus: "pending", chunks: 12, embedded: 12 }),
  // Marked parsed, but never embedded, so meaning-based search cannot see it.
  row({ title: "Ghost.pdf", parseStatus: "parsed", chunks: 40, embedded: 0 }),
]);
const late = derived.sources.find((s) => s.title === "Late Lecture.pdf")!;
const ghost = derived.sources.find((s) => s.title === "Ghost.pdf")!;
check("a 'pending' file with embeddings is reported searchable", late.state === "searchable", late.state);
check("a 'parsed' file with no embeddings is not", ghost.state === "partial", ghost.state);
check("and it says why in words a student can act on", !!ghost.note?.includes("keyword"), ghost.note ?? "");

// --- 2. problems come first, whatever their date ---------------------------
const ordered = summarizeSources([
  row({ title: "Newest and fine.pdf", ingestedAt: "2026-06-01T00:00:00Z" }),
  row({ title: "Old failure.pdf", ingestedAt: "2026-01-01T00:00:00Z", parseStatus: "failed", chunks: 0, embedded: 0, parseError: "Encrypted PDF" }),
  row({ title: "Middle.pdf", ingestedAt: "2026-03-01T00:00:00Z" }),
]);
check("a months-old failure outranks a healthy file synced today", ordered.sources[0]?.title === "Old failure.pdf", ordered.sources[0]?.title);
check("the real parse error is shown, not a euphemism", ordered.sources[0]?.note === "Encrypted PDF", ordered.sources[0]?.note ?? "");

// --- 3. the headline leads with the bad news -------------------------------
check("the headline counts what is reachable, not what was uploaded", !!ordered.summary.headline?.startsWith("2 of 3"), ordered.summary.headline ?? "");
check("and names each problem", !!ordered.summary.headline?.includes("could not be read"), ordered.summary.headline ?? "");

const healthy = summarizeSources([row(), row(), row()]);
check("a healthy course says so plainly", healthy.summary.headline === "All 3 files are indexed and searchable.", healthy.summary.headline ?? "");
check("and has nothing in the problem list", healthy.summary.unreachable === 0);

// --- 4. skipped media is explained, not just flagged -----------------------
const media = summarizeSources([
  row({ title: "lecture-recording.mp4", parseStatus: "skipped", chunks: 0, embedded: 0, pageCount: null }),
  row({ title: "weird-thing.dat", parseStatus: "skipped", chunks: 0, embedded: 0, pageCount: null }),
]);
const video = media.sources.find((s) => s.title.endsWith(".mp4"))!;
const unknown = media.sources.find((s) => s.title.endsWith(".dat"))!;
check("a video says there was no text to index", !!video.note?.includes("No text"), video.note ?? "");
check("an unknown type does not pretend to know why", !!unknown.note?.includes("could not get text"), unknown.note ?? "");

// A statistics course ships its data next to its slides. Fourteen csvs in one
// real course were being described as files Syla failed to read, which is wrong
// twice: it did not fail, and they were never documents.
const data = summarizeSources([
  row({ title: "titanic.csv", parseStatus: "skipped", chunks: 0, embedded: 0, pageCount: null }),
]);
check("a dataset is not called a failure", !!data.sources[0]?.note?.includes("dataset"), data.sources[0]?.note ?? "");

// --- 5. empty state --------------------------------------------------------
const empty = summarizeSources([]);
check("an empty course has no headline to fake", empty.summary.headline === null && empty.summary.total === 0);

// --- 6. sizes read like sizes ----------------------------------------------
check("bytes format", formatBytes(1_200_000) === "1.1 MB", String(formatBytes(1_200_000)));
check("small files", formatBytes(900) === "900 B", String(formatBytes(900)));
check("missing size is absent, not zero", formatBytes(null) === null && formatBytes(0) === null);

console.log(fail ? `\n${fail} failed` : "\nall passed");
process.exit(fail ? 1 : 0);
