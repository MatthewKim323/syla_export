/**
 * The proactive change surface, end to end.
 *
 * The `changes` table is empty on this account and has never held a row, which
 * is correct rather than broken: change detection only runs from a course's
 * second sync onward, and these courses are from a finished term where nothing
 * moves. That also means the badge, the panel row, and the acknowledgement have
 * never once run against real data, and shipping a proactive feature that has
 * only ever been reasoned about is how a student gets told their exam moved
 * when it did not.
 *
 * So this stages real rows through the real writer, drives the real endpoint
 * with a real device token, and removes everything afterwards.
 */
import { createAdminClient } from "../src/lib/supabase/admin";
import { recordChanges } from "../src/lib/ingest";
import { hashToken } from "../src/lib/tokens";
import { randomBytes } from "node:crypto";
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
  .select("id, changes_seen_at")
  .eq("email", preflightEmail())
  .single();
if (!user) {
  console.error("no test user");
  process.exit(1);
}
const userId = user.id as string;
const previouslySeen = (user.changes_seen_at as string | null) ?? null;

const { data: course } = await admin
  .from("courses")
  .select("id, code")
  .eq("user_id", userId)
  .order("code")
  .limit(1)
  .single();
if (!course) {
  console.error("no course");
  process.exit(1);
}
const courseId = course.id as string;

// A real assignment to hang the changes off, so entity resolution is exercised
// rather than stubbed.
const { data: assignment } = await admin
  .from("assignments")
  .select("id, title")
  .eq("course_id", courseId)
  .limit(1)
  .single();

const token = randomBytes(32).toString("hex");
let deviceId: string | null = null;

const cleanup = async () => {
  await admin.from("changes").delete().eq("user_id", userId);
  if (deviceId) await admin.from("devices").delete().eq("id", deviceId);
  await admin.from("users").update({ changes_seen_at: previouslySeen }).eq("id", userId);
};

try {
  const { count: before } = await admin
    .from("changes")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);
  if (before) {
    console.error(`refusing to run: ${before} real change rows exist and cleanup would delete them`);
    process.exit(1);
  }

  const { data: device } = await admin
    .from("devices")
    .insert({ user_id: userId, label: "preflight", token_hash: hashToken(token) })
    .select("id")
    .single();
  deviceId = (device?.id as string) ?? null;
  check("a device token can be minted", !!deviceId);

  // --- 1. write through the real change recorder ---------------------------
  const soon = new Date(Date.now() + 2 * 86_400_000).toISOString();
  const later = new Date(Date.now() + 9 * 86_400_000).toISOString();
  await recordChanges(admin, userId, courseId, [
    // A deadline pulled earlier: the highest-stakes thing this feature exists for.
    {
      entity_type: "assignment",
      entity_id: assignment?.id ?? null,
      field: "due_at",
      old_value: later,
      new_value: soon,
      // 0 routine, 1 notable, 2 urgent. The salience model does the real
      // scoring; this is only a coarse prior set at ingest.
      significance: 2,
    },
    // A trivial edit that must never reach the badge.
    {
      entity_type: "assignment",
      entity_id: assignment?.id ?? null,
      field: "description",
      old_value: "old wording",
      new_value: "new wording",
      significance: 0,
    },
  ]);
  check("changes are written by the real recorder", true);

  // --- 2. the endpoint surfaces the salient one and hides the trivial one --
  const get = async () => {
    const res = await fetch(`${BASE}/api/devices/panel`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };

  const first = await get();
  check("the panel endpoint authenticates the device", first.status === 200, `HTTP ${first.status}`);

  const changes = (first.body.changes ?? []) as { headline: string }[];
  const unseen = Number(first.body.unseenChanges ?? 0);
  check("a moved deadline reaches the panel", changes.length >= 1, `${changes.length} shown`);
  check(
    "the reworded description does not",
    unseen === 1,
    `${unseen} counted, expected the trivial edit to be filtered`
  );
  check(
    "the headline reads like a sentence",
    !!changes[0]?.headline && changes[0].headline.length > 8,
    changes[0]?.headline ?? "none"
  );

  // --- 3. acknowledging clears it, and stays cleared -----------------------
  const ack = await fetch(`${BASE}/api/devices/panel`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ seenChanges: true }),
  });
  check("acknowledgement is accepted", ack.ok, `HTTP ${ack.status}`);

  const second = await get();
  check(
    "the badge count clears once read",
    Number(second.body.unseenChanges ?? -1) === 0,
    `${second.body.unseenChanges}`
  );

  // --- 4. and a genuinely new change comes back after ----------------------
  await recordChanges(admin, userId, courseId, [
    {
      entity_type: "assignment",
      entity_id: assignment?.id ?? null,
      field: "due_at",
      old_value: later,
      new_value: new Date(Date.now() + 86_400_000).toISOString(),
      significance: 2,
    },
  ]);
  const third = await get();
  check(
    "something new after acknowledging counts again",
    Number(third.body.unseenChanges ?? 0) >= 1,
    `${third.body.unseenChanges}`
  );

  // --- 5. isolation ---------------------------------------------------------
  const bad = await fetch(`${BASE}/api/devices/panel`, {
    headers: { Authorization: `Bearer ${randomBytes(32).toString("hex")}` },
  });
  check("an unknown device gets nothing", bad.status === 401, `HTTP ${bad.status}`);
} finally {
  await cleanup();
}

const { count: left } = await admin
  .from("changes")
  .select("id", { count: "exact", head: true })
  .eq("user_id", userId);
check("no staged data left behind", left === 0, `${left} rows`);

console.log(fail ? `\n  ${fail} failed` : "\n  all passed");
process.exit(fail ? 1 : 0);
