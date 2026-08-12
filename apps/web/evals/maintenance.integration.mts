/**
 * The jobs that delete things.
 *
 * Everything else in Syla writes because somebody asked. These run unattended,
 * on a schedule, against production, and remove rows and files. The risk is not
 * that they fail loudly, it is that they quietly take one thing too many, so
 * what this asserts is mostly what they must *not* touch.
 *
 * Hermetic: it creates its own account, its own expired and live rows, and its
 * own storage objects, and deletes all of it in a `finally`.
 *
 *   pnpm --filter web eval:maintenance
 */
import { randomBytes } from "node:crypto";
import { createAdminClient } from "../src/lib/supabase/admin";
import { MAX_INDEXABLE_PAGES } from "@syla/core";
import { pruneExpired, pruneUnindexable, sweepOrphanedObjects } from "../src/lib/maintenance";

const admin = createAdminClient();

let failures = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

const tag = randomBytes(4).toString("hex");
const email = `maintenance-${tag}@example.invalid`;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const HOUR = 3_600_000;
const DAY = 86_400_000;

let userId: string | null = null;
const objectKeys: string[] = [];

try {
  console.log("\nDaily maintenance");

  await admin.from("allowed_emails").insert({ email, note: "maintenance eval" });
  const { data: created, error } = await admin
    .from("users")
    .insert({ email, tier: "free" })
    .select("id")
    .single();
  if (error || !created) throw new Error(`could not create account: ${error?.message}`);
  userId = created.id as string;

  // --- pruning ------------------------------------------------------------
  {
    // One of each, on both sides of the line.
    await admin.from("pairing_codes").insert([
      { code: `EXPD-${tag.slice(0, 4).toUpperCase()}`, user_id: userId, expires_at: ago(2 * DAY) },
      { code: `LIVE-${tag.slice(0, 4).toUpperCase()}`, user_id: userId, expires_at: new Date(Date.now() + HOUR).toISOString() },
    ]);
    await admin.from("rate_limits").insert([
      { bucket_key: `stale-${tag}`, window_start: ago(2 * HOUR), count: 9 },
      { bucket_key: `fresh-${tag}`, window_start: new Date().toISOString(), count: 1 },
    ]);

    const result = await pruneExpired();
    check("the prune job reports success", result.ok === true);

    const alive = async (table: string, column: string, value: string) => {
      const { count } = await admin
        .from(table)
        .select("*", { count: "exact", head: true })
        .eq(column, value);
      return (count ?? 0) > 0;
    };

    check(
      "an expired pairing code is deleted",
      !(await alive("pairing_codes", "code", `EXPD-${tag.slice(0, 4).toUpperCase()}`))
    );
    check(
      "a live one is not",
      await alive("pairing_codes", "code", `LIVE-${tag.slice(0, 4).toUpperCase()}`)
    );
    check("a stale rate-limit bucket is deleted", !(await alive("rate_limits", "bucket_key", `stale-${tag}`)));
    // The bucket somebody is being counted against right now. Deleting it would
    // hand them a fresh allowance, which is a limiter that resets itself daily.
    check("the bucket currently being counted is not", await alive("rate_limits", "bucket_key", `fresh-${tag}`));
  }

  // --- the orphan sweep ----------------------------------------------------
  {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const put = async (name: string) => {
      const key = `${userId}/${name}`;
      const { error: upErr } = await admin.storage
        .from("artifacts")
        .upload(key, bytes, { contentType: "application/octet-stream", upsert: true });
      if (upErr) throw new Error(`could not stage ${name}: ${upErr.message}`);
      objectKeys.push(key);
      return key;
    };

    const referenced = await put(`referenced-${tag}`);
    const orphan = await put(`orphan-${tag}`);

    // A row pointing at the first, so it is not an orphan.
    const { data: course } = await admin
      .from("courses")
      .insert({ user_id: userId, name: "Maintenance", code: "MNT 101" })
      .select("id")
      .single();
    await admin.from("artifacts").insert({
      user_id: userId,
      course_id: course!.id,
      canvas_id: `maintenance-${tag}`,
      kind: "other",
      title: "Referenced",
      blob_key: referenced,
      parse_status: "parsed",
    });

    const result = await sweepOrphanedObjects();
    check("the sweep job reports success", result.ok === true);

    const exists = async (key: string) => {
      const { data } = await admin.storage.from("artifacts").list(userId!, { limit: 1000 });
      return (data ?? []).some((o) => `${userId}/${o.name}` === key);
    };

    check("a referenced object survives", await exists(referenced));
    /*
     * Both objects were created seconds ago, and the sweep spares anything
     * younger than a day. That is the whole safety property: between the signed
     * upload URL and /api/artifacts/process there is a real window where a
     * perfectly good file has no row pointing at it, and a sweep without this
     * rule would delete a student's lecture slides mid-sync.
     */
    check("and so does a young orphan, because it may still be mid-upload", await exists(orphan));
  }
  // --- books get un-indexed ------------------------------------------------
  {
    const { data: course } = await admin
      .from("courses")
      .insert({ user_id: userId, name: "Books", code: "BK 101" })
      .select("id")
      .single();

    const make = async (name: string, pages: number) => {
      const { data } = await admin
        .from("artifacts")
        .insert({
          user_id: userId,
          course_id: course!.id,
          canvas_id: `${name}-${tag}`,
          kind: "other",
          title: name,
          page_count: pages,
          parse_status: "parsed",
        })
        .select("id")
        .single();
      await admin.from("chunks").insert(
        Array.from({ length: 3 }, (_, i) => ({
          user_id: userId,
          course_id: course!.id,
          artifact_id: data!.id,
          ordinal: i,
          text: `${name} chunk ${i}`,
          artifact_title: name,
        }))
      );
      return data!.id as string;
    };

    const lecture = await make(`lecture-${tag}`, 40);
    const textbook = await make(`textbook-${tag}`, MAX_INDEXABLE_PAGES + 100);

    const result = await pruneUnindexable();
    check("the prune reports success", result.ok === true);

    const chunkCount = async (id: string) => {
      const { count } = await admin
        .from("chunks")
        .select("id", { count: "exact", head: true })
        .eq("artifact_id", id);
      return count ?? 0;
    };

    check("a textbook's chunks are removed", (await chunkCount(textbook)) === 0);
    /*
     * The half that matters more. A page threshold that also swept ordinary
     * lecture decks would quietly gut every student's index, and the symptom
     * would be worse answers rather than an error.
     */
    check("a lecture deck is untouched", (await chunkCount(lecture)) === 3);

    const { data: row } = await admin
      .from("artifacts")
      .select("parse_status")
      .eq("id", textbook)
      .single();
    // Catalogued, not deleted: a student can still be told the course has it.
    check("and the textbook itself survives as a reference", row?.parse_status === "skipped", String(row?.parse_status));
  }
} finally {
  for (const key of objectKeys) {
    await admin.storage.from("artifacts").remove([key]).catch(() => undefined);
  }
  if (userId) {
    await admin.from("rate_limits").delete().like("bucket_key", `%${tag}`);
    await admin.from("users").delete().eq("id", userId);
  }
  await admin.from("allowed_emails").delete().eq("email", email);
}

console.log(failures ? `\n${failures} check(s) failed\n` : "\nAll checks passed\n");
process.exit(failures ? 1 : 0);
