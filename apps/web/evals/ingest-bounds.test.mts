/**
 * The ingest schema refuses hostile sizes.
 *
 * /api/ingest accepts JSON from anything holding a device token, which means
 * from curl. The product limits in plans.ts bound what a plan may hold; these
 * bounds refuse a single payload built to be enormous, before any row is
 * written. A legitimate sync sits an order of magnitude under every ceiling.
 *
 *   pnpm --filter web eval:ingest-bounds
 */
import {
  IngestPayload,
  TEXTUAL_MAX_BYTES,
  extractNotebookText,
  shouldExtractContent,
} from "@syla/core";

let failures = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

const course = {
  canvasCourseId: "c-1",
  code: "ECON 101",
  name: "Microeconomics",
  professor: "Dr Osei",
  term: "Fall 2026",
  canvasUrl: "https://canvas.example/courses/1",
};

const base = {
  schemaVersion: 1 as const,
  canvasBaseUrl: "https://canvas.example",
  collectedAt: "2026-08-13T00:00:00Z",
  course,
};

const announcement = {
  canvasId: "a-1",
  title: "Midterm moved",
  bodyHtml: "<p>now friday</p>",
  author: "Dr Osei",
  postedAt: "2026-08-01T00:00:00Z",
  htmlUrl: "https://canvas.example/announcements/1",
};

console.log("\nWhat a real sync looks like");
{
  const ok = IngestPayload.safeParse({ ...base, announcements: [announcement] });
  check("a normal payload parses", ok.success);

  const heavy = IngestPayload.safeParse({
    ...base,
    announcements: Array.from({ length: 200 }, (_, i) => ({ ...announcement, canvasId: `a-${i}` })),
  });
  check("a heavy but honest course parses", heavy.success);
}

console.log("\nWhat curl can build");
{
  const giant = IngestPayload.safeParse({
    ...base,
    announcements: [{ ...announcement, bodyHtml: "x".repeat(600_000) }],
  });
  check("a body past the HTML ceiling is refused", !giant.success);

  const flood = IngestPayload.safeParse({
    ...base,
    announcements: Array.from({ length: 1_001 }, (_, i) => ({ ...announcement, canvasId: `a-${i}` })),
  });
  check("an array past its ceiling is refused", !flood.success);

  const longTitle = IngestPayload.safeParse({
    ...base,
    course: { ...course, name: "x".repeat(10_000) },
  });
  check("a ten-thousand-character course name is refused", !longTitle.success);

  const deepRubric = IngestPayload.safeParse({
    ...base,
    assignments: [
      {
        canvasId: "as-1",
        title: "PS1",
        descriptionHtml: null,
        dueAt: null,
        unlockAt: null,
        lockAt: null,
        pointsPossible: 10,
        submissionTypes: ["online_upload"],
        htmlUrl: null,
        workflowState: null,
        submittedAt: null,
        score: null,
        grade: null,
        rubric: { pad: "x".repeat(300_000) },
        updatedAtSource: null,
      },
    ],
  });
  check("an oversized rubric blob is refused", !deepRubric.success);

  const warningsFlood = IngestPayload.safeParse({
    ...base,
    warnings: Array.from({ length: 51 }, (_, i) => `w${i}`),
  });
  check("a warnings flood is refused", !warningsFlood.success);
}

console.log("\nWhat counts as course text");
{
  // Canvas serves code and markup files as octet-stream; the filename is the
  // honest signal. This is the rule that made "Lab 1-4" findable at all.
  check(
    "an .Rmd lab is extractable despite a binary mime",
    shouldExtractContent("application/octet-stream", 13_200, undefined, "lab1_PSTAT126_Summer26.Rmd")
  );
  check(
    "so are notebooks, scripts, and TeX",
    ["hw2.ipynb", "lecture_code.R", "notes.tex", "queries.sql", "README.md"].every((t) =>
      shouldExtractContent(null, 50_000, undefined, t)
    )
  );
  check(
    "a csv is still refused: datasets are catalogued, never indexed",
    !shouldExtractContent("application/octet-stream", 50_000, undefined, "survey_data.csv")
  );
  check(
    "and a mime the allowlist already trusts still works without a title",
    shouldExtractContent("application/pdf", 50_000)
  );
  check(
    "text admitted by name has its own tighter ceiling",
    !shouldExtractContent(null, TEXTUAL_MAX_BYTES + 1, undefined, "dump.txt")
  );
  check(
    "case does not matter",
    shouldExtractContent(null, 1_000, undefined, "LAB4.RMD")
  );
}

console.log("\nNotebooks reduce to their cells");
{
  const nb = JSON.stringify({
    cells: [
      { cell_type: "markdown", source: ["# Lab 2\n", "Fit the model."] },
      { cell_type: "code", source: ["fit <- lm(y ~ x)\n", "summary(fit)"] },
      { cell_type: "code", source: [], outputs: [{ data: { "text/plain": "HUGE DATAFRAME DUMP" } }] },
      { cell_type: "raw", source: ["renderer directive"] },
    ],
  });
  const text = extractNotebookText(nb);
  check("markdown cells survive", text.includes("# Lab 2"));
  check("code cells survive, fenced", text.includes("```") && text.includes("lm(y ~ x)"));
  check("outputs are dropped", !text.includes("HUGE DATAFRAME DUMP"));
  check("raw cells are dropped", !text.includes("renderer directive"));
  check("malformed JSON degrades to the raw text", extractNotebookText("not json at all") === "not json at all");
  check("an empty notebook degrades rather than vanishing", extractNotebookText("{}") === "{}");
}

console.log(failures ? `\n${failures} check(s) failed\n` : "\nAll checks passed\n");
process.exit(failures ? 1 : 0);
