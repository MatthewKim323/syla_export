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
import { IngestPayload } from "@syla/core";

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

console.log(failures ? `\n${failures} check(s) failed\n` : "\nAll checks passed\n");
process.exit(failures ? 1 : 0);
