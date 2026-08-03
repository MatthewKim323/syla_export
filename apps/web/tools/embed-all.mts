/**
 * Embed everything still pending, for the account holding the corpus.
 *
 * Needed after a reparse. Re-chunking replaces rows with fresh ones that have
 * no embedding, so between the reparse and this the vector half of retrieval
 * silently misses that material: keyword search still answers, which makes the
 * gap look like a quality regression rather than an unfinished job.
 *
 * Normally the extension's sync does this. This exists so a reparse does not
 * depend on a student happening to open their browser.
 */
import { createHash, randomBytes } from "node:crypto";
import { createAdminClient } from "../src/lib/supabase/admin.ts";

const BASE = process.argv.find((a) => a.startsWith("--base="))?.split("=")[1] ?? "http://localhost:3000";
const admin = createAdminClient();

const { data: owner } = await admin
  .from("chunks").select("user_id").is("embedding", null).limit(1).single();
if (!owner) {
  console.log("Nothing pending.");
  process.exit(0);
}
const userId = owner.user_id as string;

// A throwaway device, because /api/embed/run authenticates as the extension.
const token = `syla_dev_${randomBytes(32).toString("hex")}`;
const { data: device } = await admin
  .from("devices")
  .insert({ user_id: userId, token_hash: createHash("sha256").update(token).digest("hex"), label: "embed-all" })
  .select("id").single();

let embedded = 0;
let cost = 0;
try {
  for (let pass = 0; pass < 500; pass++) {
    const res = await fetch(`${BASE}/api/embed/run`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error(`failed: ${JSON.stringify(body).slice(0, 160)}`);
      break;
    }
    embedded += body.embedded ?? 0;
    cost += body.costUsd ?? 0;
    process.stdout.write(`\r  ${embedded} embedded, ${body.remaining} to go, $${cost.toFixed(4)}   `);
    if (!body.remaining) break;
    // No forward progress: stop rather than spin.
    if (!body.embedded && !body.chunksCreated) break;
  }
} finally {
  await admin.from("devices").delete().eq("id", device!.id);
}

const { count: left } = await admin
  .from("chunks").select("id", { count: "exact", head: true }).is("embedding", null);
console.log(`\n\n${embedded} embedded for $${cost.toFixed(4)}. ${left} still pending.`);
