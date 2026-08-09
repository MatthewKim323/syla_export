/**
 * Revoking a browser you no longer have.
 *
 * The extension can sign itself out through `DELETE /api/devices/me`, and that
 * path was covered. The one that matters more never was: revoking a device from
 * the website, which is what a student reaches for after leaving a laptop
 * somewhere. It shipped broken and stayed broken, because the route compared
 * `devices.user_id` against the *auth* user's id while that column references
 * `users.id`. Two uuids that never collide, so the delete matched nothing and
 * Disconnect returned 404 for every student on every click.
 *
 * It failed closed, which is why no test caught it and no alarm fired: nobody
 * could revoke anyone else's browser either. The only person who could tell was
 * the one who needed it to work.
 *
 * So this asserts both halves, because fixing one by breaking the other is the
 * obvious way to make it worse:
 *
 *   1. the owner's revocation actually revokes, and the token dies with it
 *   2. somebody else's revocation still does not
 *
 * Hermetic. It creates two accounts and their devices and deletes all of it in
 * a `finally`, so it never touches a real student's data.
 */
import { randomBytes, createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createAdminClient } from "../src/lib/supabase/admin";

const BASE = process.env.PREFLIGHT_BASE ?? process.env.BASE ?? "http://localhost:3000";

let fail = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) fail++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

const admin = createAdminClient();
const sha = (v: string) => createHash("sha256").update(v).digest("hex");

/**
 * Pointed at the wrong host every request 307s to the canonical one, and the
 * checks below would grade the redirect instead of the route. Same guard as
 * admission.mts, and for the same reason.
 */
const probe = await fetch(`${BASE}/api/waitlist`, {
  method: "POST",
  redirect: "manual",
  headers: { "Content-Type": "application/json" },
  body: "{}",
});
if (probe.status === 307 || probe.status === 308) {
  console.error(`  ${BASE} redirects to ${probe.headers.get("location")}. Point PREFLIGHT_BASE at the canonical host.`);
  process.exit(1);
}

interface Actor {
  email: string;
  password: string;
  authUserId: string;
  userId: string;
  deviceId: string;
  deviceToken: string;
  cookie: string;
}

const actors: Actor[] = [];

/** An approved account, a real session cookie, and a paired device. */
async function provision(label: string): Promise<Actor> {
  const email = `revocation-${label}-${randomBytes(4).toString("hex")}@example.invalid`;
  const password = randomBytes(16).toString("hex");

  // Allowlist first. `enforce_user_allowlist` fires on insert of public.users,
  // which the auth bridge does the instant the auth user exists, so doing this
  // in the other order lands the account as pending and every route 403s.
  await admin.from("allowed_emails").insert({ email, note: "revocation preflight" });

  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !created?.user) throw new Error(`could not create ${label}: ${error?.message}`);

  const { data: row } = await admin
    .from("users")
    .select("id, access_status")
    .eq("auth_user_id", created.user.id)
    .single();
  if (!row) throw new Error(`auth bridge produced no users row for ${label}`);
  if (row.access_status !== "approved") {
    throw new Error(`${label} landed as ${row.access_status}, not approved`);
  }

  const deviceToken = `syla_dev_${randomBytes(32).toString("hex")}`;
  const { data: device, error: deviceError } = await admin
    .from("devices")
    .insert({ user_id: row.id, token_hash: sha(deviceToken), label: `revocation ${label}` })
    .select("id")
    .single();
  if (deviceError || !device) throw new Error(`could not pair ${label}: ${deviceError?.message}`);

  const anon = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } }
  );
  const { data: session } = await anon.auth.signInWithPassword({ email, password });
  if (!session?.session) throw new Error(`could not sign ${label} in`);

  // The proxy reads the Supabase session cookie, so send it as one.
  const projectRef = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split(".")[0];
  const cookie = `sb-${projectRef}-auth-token=${encodeURIComponent(
    JSON.stringify({
      access_token: session.session.access_token,
      refresh_token: session.session.refresh_token,
      expires_at: session.session.expires_at,
      token_type: "bearer",
      user: session.session.user,
    })
  )}`;

  const actor: Actor = {
    email,
    password,
    authUserId: created.user.id,
    userId: row.id as string,
    deviceId: device.id as string,
    deviceToken,
    cookie,
  };
  actors.push(actor);
  return actor;
}

/** Whether a device token still authenticates. The only definition of revoked. */
async function tokenWorks(token: string): Promise<number> {
  const res = await fetch(`${BASE}/api/devices/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return res.status;
}

const cleanup = async () => {
  for (const a of actors) {
    await admin.auth.admin.deleteUser(a.authUserId).catch(() => {});
    await admin.from("users").delete().eq("id", a.userId);
    await admin.from("allowed_emails").delete().eq("email", a.email);
  }
};

try {
  console.log("\nDevice revocation from the website");

  const owner = await provision("owner");
  const other = await provision("other");

  // --- the device is live to begin with ------------------------------------
  // Stated rather than assumed: a test that revokes a token which never worked
  // proves nothing, and that is exactly the shape the original bug had.
  check("a paired device authenticates before revocation", (await tokenWorks(owner.deviceToken)) === 200);

  // --- somebody else cannot revoke it --------------------------------------
  // Checked before the owner's own revocation, so this cannot pass by
  // accidentally testing an already-deleted row.
  const stranger = await fetch(`${BASE}${"/api/devices/"}${owner.deviceId}`, {
    method: "DELETE",
    headers: { cookie: other.cookie },
    redirect: "manual",
  });
  check("another student's session cannot revoke it", stranger.status === 404, `HTTP ${stranger.status}`);
  check("and the token still works afterwards", (await tokenWorks(owner.deviceToken)) === 200);

  // --- the owner can ---------------------------------------------------------
  const revoke = await fetch(`${BASE}${"/api/devices/"}${owner.deviceId}`, {
    method: "DELETE",
    headers: { cookie: owner.cookie },
    redirect: "manual",
  });
  const body = await revoke.json().catch(() => ({}));
  check(
    "the owner's session revokes it",
    revoke.status === 200 && body.revoked === true,
    `HTTP ${revoke.status} ${JSON.stringify(body).slice(0, 80)}`
  );

  // The assertion the whole file exists for. A 200 that leaves the credential
  // alive is worse than a 404, because it tells a student they are safe.
  check("and the device token stops authenticating", (await tokenWorks(owner.deviceToken)) === 401);

  const { count: remaining } = await admin
    .from("devices")
    .select("id", { count: "exact", head: true })
    .eq("id", owner.deviceId);
  check("the row is gone, not flagged", (remaining ?? 0) === 0);

  // --- and the other student is untouched -----------------------------------
  check("the other student's device is unaffected", (await tokenWorks(other.deviceToken)) === 200);

  // --- revoking something already gone is a 404, not a 500 -------------------
  const again = await fetch(`${BASE}${"/api/devices/"}${owner.deviceId}`, {
    method: "DELETE",
    headers: { cookie: owner.cookie },
    redirect: "manual",
  });
  check("revoking it twice is a clean 404", again.status === 404, `HTTP ${again.status}`);
} finally {
  await cleanup();
}

console.log(fail ? `\n${fail} check(s) failed\n` : "\nAll checks passed\n");
process.exit(fail ? 1 : 0);
