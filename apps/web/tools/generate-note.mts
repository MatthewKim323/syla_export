/**
 * Generate a lecture note from a real deck.
 *
 *   pnpm note --deck "Regularization" --dry     assemble only, spend nothing
 *   pnpm note --deck "Regularization"           generate and print
 *   pnpm note --deck "Regularization" --save    generate and store
 *
 * --dry exists because everything expensive about this pipeline happens before
 * the model call: choosing which pages need vision, subsetting the PDF, and
 * assembling the prompt. Those are worth proving against real decks without
 * spending anything, and a dry run reports exactly what the paid run would send.
 */
import { createClient } from "@supabase/supabase-js";
import { PDFDocument } from "pdf-lib";
import { pagesNeedingVision, buildUserPrompt, NOTE_SYSTEM } from "../src/lib/notes/prompt.ts";

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const has = (name: string) => process.argv.includes(`--${name}`);

const deckQuery = arg("deck");
if (!deckQuery) {
  console.error("usage: pnpm note --deck <title fragment> [--dry] [--save] [--model <id>]");
  process.exit(1);
}

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

const { data: artifact } = await db
  .from("artifacts")
  .select("id, user_id, course_id, title, page_count, blob_key, content_hash, effective_date, parse_status")
  .ilike("title", `%${deckQuery}%`)
  .eq("kind", "slides")
  .eq("parse_status", "parsed")
  .order("page_count", { ascending: false })
  .limit(1)
  .maybeSingle();

if (!artifact) {
  console.error(`no parsed slide deck matching "${deckQuery}"`);
  process.exit(1);
}

const [{ data: course }, { data: chunks }] = await Promise.all([
  db.from("courses").select("code, name, professor, term").eq("id", artifact.course_id).single(),
  db.from("chunks").select("page, text, math_score").eq("artifact_id", artifact.id).order("ordinal"),
]);

const byPage = new Map<number, { text: string[]; math: number }>();
for (const c of chunks ?? []) {
  if (c.page == null) continue;
  const slot = byPage.get(c.page) ?? { text: [], math: 0 };
  const body = c.text.includes("\n\n") ? c.text.slice(c.text.indexOf("\n\n") + 2) : c.text;
  slot.text.push(body.trim());
  slot.math = Math.max(slot.math, c.math_score ?? 0);
  byPage.set(c.page, slot);
}
const pages = [...byPage.entries()]
  .map(([page, v]) => ({ page, text: v.text.join("\n"), mathScore: v.math }))
  .sort((a, b) => a.page - b.page);

const pageCount = artifact.page_count ?? 0;
const vision = pagesNeedingVision(pages, pageCount);
const prompt = buildUserPrompt(
  {
    code: course?.code ?? null,
    name: course?.name ?? "",
    professor: course?.professor ?? null,
    term: course?.term ?? null,
    deckTitle: artifact.title,
    pageCount,
    neighbours: [],
  },
  pages,
  vision
);

// ~3.6 chars per token on prose with this much notation. Close enough to size
// a request; the real number comes back in usage.
const est = (s: string) => Math.round(s.length / 3.6);

console.log(`deck        ${artifact.title}`);
console.log(`course      ${course?.code ?? "?"}  ${course?.professor ?? ""}`);
console.log(`pages       ${pageCount} declared, ${pages.length} with text`);
console.log(`vision      ${vision.length ? vision.join(", ") : "none"}  (${((vision.length / pageCount) * 100).toFixed(1)}% of deck)`);
console.log(`  reason    ${pageCount - pages.length} blank, ${pages.filter((p) => p.mathScore >= 0.3).length} maths-heavy`);
console.log(`prompt      ~${est(prompt).toLocaleString()} text tokens (system ~${est(NOTE_SYSTEM).toLocaleString()})`);

if (vision.length && artifact.blob_key) {
  const { data: file } = await db.storage.from("artifacts").download(artifact.blob_key);
  if (!file) {
    console.log(`subset      FAILED: deck bytes not in storage`);
  } else {
    const src = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { ignoreEncryption: true });
    const out = await PDFDocument.create();
    const copied = await out.copyPages(src, vision.map((p) => p - 1).filter((i) => i < src.getPageCount()));
    copied.forEach((p) => out.addPage(p));
    const bytes = await out.save();
    console.log(`subset      ${out.getPageCount()} pages, ${(bytes.length / 1024).toFixed(0)}KB, ~${(out.getPageCount() * 4784).toLocaleString()} image tokens`);
  }
}

const estIn = est(prompt) + est(NOTE_SYSTEM) + vision.length * 4784;
for (const [m, p] of [["haiku-4-5", { i: 1, o: 5 }], ["sonnet-5", { i: 3, o: 15 }], ["opus-5", { i: 5, o: 25 }]] as const) {
  const cost = (estIn * p.i) / 1e6 + (3000 * p.o) / 1e6;
  console.log(`  ${m.padEnd(11)} ~$${cost.toFixed(4)} per note   (~$${(cost * 125).toFixed(2)} for 125)`);
}

if (has("dry")) {
  console.log(`\n--- first 900 chars of the user turn ---\n${prompt.slice(0, 900)}`);
  process.exit(0);
}

if (!process.env.ANTHROPIC_API_KEY) {
  console.error("\nANTHROPIC_API_KEY is not set. Add it to apps/web/.env.local to generate.");
  process.exit(1);
}

const { generateNote } = await import("../src/lib/notes/generate.ts");
const result = await generateNote(
  { artifactId: artifact.id, courseId: artifact.course_id, userId: artifact.user_id },
  { model: arg("model") }
);

console.log(`\nmodel       ${result.model}`);
console.log(`tokens      ${result.inputTokens.toLocaleString()} in, ${result.outputTokens.toLocaleString()} out`);
console.log(`cost        $${result.costUsd.toFixed(4)}`);
console.log(`time        ${(result.ms / 1000).toFixed(1)}s`);
console.log(`words       ${result.words}`);
const withWhy = result.note.arc.filter((s) => s.why).length;
const pts = result.note.arc.reduce((n, s) => n + s.points.length, 0);
console.log(`arc         ${result.note.arc.length} steps, ${withWhy} carrying a why, ${(pts / Math.max(result.note.arc.length, 1)).toFixed(1)} points each`);
console.log(`also        ${result.note.formulas.length} formulas, ${result.note.traps.length} traps, ${result.note.examples.length} examples`);
console.log(`citations   ${result.badCitations.length ? `BAD: ${result.badCitations.join(", ")}` : "all within the deck"}`);
console.log(`\n${result.note.title}\n${result.note.oneLine}\n`);
result.note.arc.forEach((s, i) => {
  console.log(`  ${i + 1}. ${s.heading}`);
  if (s.why) console.log(`     why: ${s.why}`);
});

if (has("save")) {
  const { error } = await db.from("lecture_notes").upsert(
    {
      user_id: artifact.user_id,
      course_id: artifact.course_id,
      artifact_id: artifact.id,
      source_hash: artifact.content_hash,
      tier: "slides",
      status: result.badCitations.length ? "degraded" : "ready",
      model: result.model,
      doc: result.note,
      lecture_number: result.note.lectureNumber,
      lecture_date: artifact.effective_date,
      input_tokens: result.inputTokens,
      output_tokens: result.outputTokens,
      cost_usd: result.costUsd,
    },
    { onConflict: "artifact_id,source_hash,tier" }
  );
  console.log(error ? `\nsave failed: ${error.message}` : `\nsaved`);
}
