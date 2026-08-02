/**
 * Re-parse artifacts already in storage.
 *
 * Needed whenever the parser changes: stored chunks were produced by whatever
 * the extractor did at ingest time, and a fix to the extractor does not reach
 * them. Two changes have already required this. Math reconstruction, which
 * turned "Y= K T1 4L T1 2" back into Y = K^(1/4) L^(1/2), and the word-spacing
 * fix that followed it, which had been running words together in 18% of chunks.
 *
 *   pnpm reparse --course="PSTAT 126"    one course
 *   pnpm reparse --all                   everything with stored bytes
 *   pnpm reparse --course=... --dry      count only, change nothing
 *
 * Re-chunking alone does not re-embed. New chunks land with a null embedding
 * and the extension's next sync picks them up, or POST /api/embed/run does.
 * Cost is roughly $0.13 per million tokens, so a few thousand chunks is cents.
 */
import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { processArtifact } from "../src/lib/artifact-process.ts";

const args = process.argv.slice(2);
const value = (n: string) => args.find((a) => a.startsWith(`--${n}=`))?.split("=").slice(1).join("=");
const COURSE = value("course");
const ALL = args.includes("--all");
const DRY = args.includes("--dry");

if (!COURSE && !ALL) {
  console.error("Pass --course=<code prefix> or --all.");
  process.exit(2);
}

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } }
);

let query = admin
  .from("artifacts")
  .select("id, user_id, course_id, title, mime, content_hash, blob_key, courses(code)")
  .not("blob_key", "is", null)
  .eq("parse_status", "parsed");

if (COURSE) {
  const { data: courses } = await admin.from("courses").select("id, code");
  const matched = (courses ?? []).filter((c) => (c.code as string)?.startsWith(COURSE));
  if (!matched.length) {
    console.error(`No course code starts with "${COURSE}".`);
    process.exit(2);
  }
  console.log(`courses: ${matched.map((c) => c.code).join(", ")}`);
  query = query.in("course_id", matched.map((c) => c.id));
}

const { data: artifacts, error } = await query;
if (error) throw new Error(error.message);

console.log(`${artifacts?.length ?? 0} artifacts with stored bytes\n`);
if (DRY) {
  for (const a of artifacts ?? []) console.log(`  would reparse: ${a.title}`);
  process.exit(0);
}

let done = 0;
let failed = 0;
let chunksBefore = 0;
let chunksAfter = 0;

for (const a of artifacts ?? []) {
  const { count: before } = await admin
    .from("chunks").select("id", { count: "exact", head: true }).eq("artifact_id", a.id);
  chunksBefore += before ?? 0;

  try {
    const { data: blob, error: dlError } = await admin.storage
      .from("artifacts").download(a.blob_key as string);
    if (dlError || !blob) throw new Error(dlError?.message ?? "no object");

    const bytes = new Uint8Array(await blob.arrayBuffer());
    const contentHash = createHash("sha256").update(bytes).digest("hex");

    const result = await processArtifact(admin, {
      userId: a.user_id as string,
      artifact: a as never,
      bytes,
      contentHash,
      storageKey: a.blob_key as string,
    });

    const { count: after } = await admin
      .from("chunks").select("id", { count: "exact", head: true }).eq("artifact_id", a.id);
    chunksAfter += after ?? 0;

    if (result.status === "parsed") {
      done++;
      console.log(`  ok    ${String(before).padStart(4)} -> ${String(after).padStart(4)} chunks  ${a.title}`);
    } else {
      failed++;
      console.log(`  ${result.status.padEnd(5)} ${a.title}`);
    }
  } catch (e) {
    failed++;
    console.log(`  FAIL  ${a.title}: ${(e as Error).message}`);
  }
}

const { count: pending } = await admin
  .from("chunks").select("id", { count: "exact", head: true }).is("embedding", null);

console.log(
  `\n${done} reparsed, ${failed} failed. Chunks ${chunksBefore} -> ${chunksAfter}.\n` +
    `${pending} chunks now await embedding: run a sync, or POST /api/embed/run.`
);
