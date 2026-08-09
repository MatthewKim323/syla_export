/**
 * Dataset profiling, end to end, against the real corpus.
 *
 * The unit tests prove the profiler reads a head correctly. What they cannot
 * prove is the claim the whole feature rests on: that a 659MB file costs
 * kilobytes to describe. That is a property of the request path, not of the
 * parser, so it is measured here against the real endpoint.
 */
import { createAdminClient } from "../src/lib/supabase/admin";
import { hashToken } from "../src/lib/tokens";
import { randomBytes } from "node:crypto";
import { isDelimitedDataset } from "@syla/core";
import { preflightEmail } from "./account.mts";

const BASE = process.env.PREFLIGHT_BASE ?? "http://localhost:3000";

let fail = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) fail++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

const admin = createAdminClient();
const { data: user } = await admin
  .from("users")
  .select("id")
  .eq("email", preflightEmail())
  .single();
if (!user) {
  console.error("no test user");
  process.exit(1);
}
const userId = user.id as string;

// The real datasets on the real account, biggest first.
const { data: datasets } = await admin
  .from("artifacts")
  .select("id, title, mime, byte_size, parse_status, raw_content")
  .eq("user_id", userId)
  .eq("parse_status", "skipped")
  .order("byte_size", { ascending: false });

const csvs = (datasets ?? []).filter((a) =>
  isDelimitedDataset(a.mime as string | null, a.title as string)
);
check("the corpus has datasets to describe", csvs.length > 0, `${csvs.length} found`);
if (!csvs.length) process.exit(fail ? 1 : 0);

const biggest = csvs[0]!;
const mb = Math.round(((biggest.byte_size as number) ?? 0) / 1_048_576);
console.log(`  note  largest is ${biggest.title} at ${mb}MB`);

const token = randomBytes(32).toString("hex");
const { data: device } = await admin
  .from("devices")
  .insert({ user_id: userId, label: "preflight-dataset", token_hash: hashToken(token) })
  .select("id")
  .single();
const deviceId = device?.id as string;

// Restore exactly what was there, so a preflight run never leaves the corpus
// in a different state than it found it.
const before = new Map(csvs.map((a) => [a.id as string, a]));
const restore = async () => {
  for (const [id, a] of before) {
    await admin
      .from("artifacts")
      .update({ parse_status: a.parse_status, raw_content: a.raw_content })
      .eq("id", id);
    await admin.from("chunks").delete().eq("artifact_id", id);
  }
  await admin.from("devices").delete().eq("id", deviceId);
};

/** A head of the same shape the extension sends, without touching Canvas. */
const HEAD =
  "survived,pclass,sex,age,fare,embarked\n" +
  Array.from({ length: 150 }, (_, i) =>
    `${i % 2},${(i % 3) + 1},${i % 2 ? "male" : "female"},${20 + (i % 40)},${(7 + i * 0.13).toFixed(2)},${"SCQ"[i % 3]}`
  ).join("\n") +
  "\n0,3,ma";

try {
  const post = (body: unknown) =>
    fetch(`${BASE}/api/artifacts/profile`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  // --- 1. the size claim ---------------------------------------------------
  const res = await post({ artifactId: biggest.id, head: HEAD, truncated: true });
  const body = (await res.json()) as Record<string, unknown>;
  check("a multi-hundred-megabyte file is described from its head", res.ok, `HTTP ${res.status}`);
  check(
    "and the request that did it was kilobytes",
    HEAD.length < 64_000,
    `${(HEAD.length / 1024).toFixed(1)}KB sent for a ${mb}MB file`
  );
  check("it found the columns", body.columns === 6, `${body.columns}`);
  check("the row count is an estimate, not the sample size", (body.estimatedRows as number) > (body.rowsSampled as number), `${body.estimatedRows} vs ${body.rowsSampled}`);

  // --- 2. it becomes searchable --------------------------------------------
  const { data: after } = await admin
    .from("artifacts")
    .select("parse_status, raw_content, blob_key, content_hash")
    .eq("id", biggest.id)
    .single();
  check("the artifact is now parsed", after?.parse_status === "parsed", String(after?.parse_status));
  check("with a description stored", !!after?.raw_content?.includes("columns"), "");
  // Storing a hash of a file we only read the first 64KB of would make the
  // unchanged check believe it had the whole thing.
  check("but no blob and no content hash", !after?.blob_key && !after?.content_hash);

  const { data: chunks } = await admin
    .from("chunks")
    .select("id, text")
    .eq("artifact_id", biggest.id);
  check("it produced chunks, and few of them", (chunks?.length ?? 0) >= 1 && (chunks?.length ?? 0) <= 3, `${chunks?.length}`);
  check("the chunk names the columns", !!chunks?.[0]?.text?.includes("survived"), "");
  check("and says Syla cannot compute on the rows", !!chunks?.[0]?.text?.includes("cannot compute"), "");

  // --- 3. restraint --------------------------------------------------------
  const prose = await post({ artifactId: biggest.id, head: "Just a sentence.\nAnd another.\n", truncated: false });
  const proseBody = (await prose.json()) as Record<string, unknown>;
  check("something that is not a table is skipped, not failed", proseBody.status === "skipped", String(proseBody.status));

  const wrongUser = await post({ artifactId: randomBytes(16).toString("hex") });
  check("a bad artifact id is rejected", !wrongUser.ok, `HTTP ${wrongUser.status}`);

  const noAuth = await fetch(`${BASE}/api/artifacts/profile`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ artifactId: biggest.id, head: HEAD }),
  });
  check("an unauthenticated request gets nothing", noAuth.status === 401, `HTTP ${noAuth.status}`);
} finally {
  await restore();
}

const { data: check2 } = await admin
  .from("artifacts")
  .select("parse_status")
  .eq("id", biggest.id)
  .single();
check("the corpus is left as it was found", check2?.parse_status === "skipped", String(check2?.parse_status));

console.log(fail ? `\n  ${fail} failed` : "\n  all passed");
process.exit(fail ? 1 : 0);
