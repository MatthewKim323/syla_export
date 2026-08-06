/**
 * Nobody uses the backend until they are on the list.
 *
 * Anyone can request a magic link, so anyone can hold a valid session. The
 * question this file answers is what that session is actually worth, and until
 * now the answer was more than it should have been: the approval gate was
 * enforced on ingest, MCP, OAuth, and grants, but not on the fourteen
 * session-authed API routes. Row-level security meant a stranger could never
 * see anyone else's data, so this was a spending question rather than a breach,
 * but /api/search embeds a query with a paid model and /api/devices/code begins
 * pairing an extension.
 *
 * Signs in as a genuinely unapproved account rather than asserting on config,
 * because the interesting failure is a route that quietly does not go through
 * whatever is supposed to stop it.
 */
import { createClient } from "@supabase/supabase-js";
import { createAdminClient } from "../src/lib/supabase/admin";
import { randomBytes } from "node:crypto";

const BASE = process.env.PREFLIGHT_BASE ?? process.env.BASE ?? "http://localhost:3000";

let fail = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) fail++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

const admin = createAdminClient();

/**
 * A redirect is not an answer.
 *
 * Pointed at the wrong host, every request 307s to the canonical one and the
 * checks below quietly grade the redirect instead of the route. That is the
 * same failure that made a run against localhost report as production, so it
 * stops the run rather than colouring one line red.
 */
const probe = await fetch(`${BASE}/api/waitlist`, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/json" }, body: "{}" });
if (probe.status === 307 || probe.status === 308) {
  console.error(`  ${BASE} redirects to ${probe.headers.get("location")}. Point PREFLIGHT_BASE at the canonical host.`);
  process.exit(1);
}

const email = `admission-${randomBytes(4).toString("hex")}@example.invalid`;
const password = randomBytes(16).toString("hex");

let authUserId: string | null = null;

const cleanup = async () => {
  if (authUserId) await admin.auth.admin.deleteUser(authUserId).catch(() => {});
  await admin.from("users").delete().eq("email", email);
  await admin.from("allowed_emails").delete().eq("email", email);
};

try {
  // A stranger who signed up. No invite, no allowed_emails row.
  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !created.user) {
    console.error(`could not create test user: ${error?.message}`);
    process.exit(1);
  }
  authUserId = created.user.id;

  const { data: row } = await admin
    .from("users")
    .select("access_status")
    .eq("auth_user_id", authUserId)
    .maybeSingle();
  check(
    "an uninvited signup lands as pending, not approved",
    row?.access_status === "pending",
    String(row?.access_status)
  );

  await admin
    .from("users")
    .update({ access_status: "approved", approved_at: new Date().toISOString() })
    .eq("auth_user_id", authUserId);
  const { data: forced } = await admin
    .from("users")
    .select("access_status")
    .eq("auth_user_id", authUserId)
    .single();
  check(
    "access_status cannot bypass the allowlist",
    forced?.access_status === "pending",
    String(forced?.access_status)
  );

  // A real session, exactly as the browser would hold one.
  const anon = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } }
  );
  const { data: session } = await anon.auth.signInWithPassword({ email, password });
  const token = session?.session?.access_token;
  check("and can still obtain a session", !!token, token ? "" : "no token");

  if (!token) throw new Error("no session to test with");

  const direct = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } }
  );
  const { data: directRows } = await direct.from("users").select("id");
  check("RLS exposes no account row to a pending session", directRows?.length === 0);

  // The proxy reads the Supabase session cookie, so send it as one.
  const projectRef = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split(".")[0];
  const cookie = `sb-${projectRef}-auth-token=${encodeURIComponent(
    JSON.stringify({
      access_token: token,
      refresh_token: session!.session!.refresh_token,
      expires_at: session!.session!.expires_at,
      token_type: "bearer",
      user: session!.session!.user,
    })
  )}`;

  const hit = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { ...(init.headers ?? {}), cookie, "Content-Type": "application/json" },
      redirect: "manual",
    });
    return res.status;
  };

  // --- the routes that were open --------------------------------------------
  const closed: [string, RequestInit?][] = [
    ["/api/search?q=test"],
    ["/api/prefs", { method: "POST", body: "{}" }],
    ["/api/palette"],
    ["/api/devices/code", { method: "POST", body: "{}" }],
    ["/api/billing/checkout", { method: "POST", body: "{}" }],
    ["/api/me/export"],
  ];

  for (const [path, init] of closed) {
    const status = await hit(path, init);
    check(
      `a pending account is refused by ${path.split("?")[0]}`,
      status === 403 || status === 401,
      `HTTP ${status}`
    );
  }

  // --- and the narrow set that must stay reachable --------------------------
  // Someone on the waitlist has to be able to ask to be let in, and to leave.
  const waitlist = await hit("/api/waitlist", {
    method: "POST",
    body: JSON.stringify({ email, reason: "preflight" }),
  });
  check("but can still ask to be admitted", waitlist !== 403, `HTTP ${waitlist}`);

  const del = await hit("/api/me", { method: "DELETE", body: JSON.stringify({}) });
  check("and can still delete their own account", del !== 403, `HTTP ${del}`);

  // --- the page gate still redirects rather than 403ing ---------------------
  const page = await fetch(`${BASE}/home`, { headers: { cookie }, redirect: "manual" });
  check(
    "the dashboard sends them to the waiting page, not an error",
    page.status === 307 || page.status === 302,
    `HTTP ${page.status}`
  );

  // --- approving them opens it -----------------------------------------------
  // The gate has to be a gate, not a wall: proving it blocks means nothing if
  // it also blocks the people it is supposed to let through.
  await admin.from("allowed_emails").insert({ email, note: "admission preflight" });

  const afterApproval = await hit("/api/palette");
  check("approving the account opens the same route", afterApproval < 400, `HTTP ${afterApproval}`);

  await admin.from("allowed_emails").delete().eq("email", email);
  const afterRemoval = await hit("/api/palette");
  check("removing the email closes the same route", afterRemoval === 403, `HTTP ${afterRemoval}`);
} finally {
  await cleanup();
}

const { count: left } = await admin
  .from("users")
  .select("id", { count: "exact", head: true })
  .eq("email", email);
check("no test account left behind", left === 0, `${left}`);

console.log(fail ? `\n  ${fail} failed` : "\n  all passed");
process.exit(fail ? 1 : 0);
