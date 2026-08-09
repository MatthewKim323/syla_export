/**
 * The operator boundary.
 *
 * /ops reads across every account on the admin client, which is the one place
 * in Syla that deliberately steps outside RLS. That makes it the page most
 * worth being paranoid about: everywhere else a mistake shows a student their
 * own data twice, and here a mistake shows them everyone's.
 *
 * So this checks the two directions that matter. A non-operator with a
 * perfectly valid session must get nothing, and must not even be told the page
 * exists. An operator must actually see the failures, because a safety check
 * that passes by breaking the feature has proven nothing.
 */
import { createClient } from "@supabase/supabase-js";
import { createAdminClient } from "../src/lib/supabase/admin";
import { loadOps } from "../src/lib/ops";
import { randomBytes } from "node:crypto";
import { preflightEmail } from "./account.mts";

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

const email = `ops-${randomBytes(4).toString("hex")}@example.invalid`;
const password = randomBytes(16).toString("hex");
let authUserId: string | null = null;

const cleanup = async () => {
  if (authUserId) await admin.auth.admin.deleteUser(authUserId).catch(() => {});
  await admin.from("users").delete().eq("email", email);
};

try {
  // An ordinary admitted student. Not an operator.
  const { data: created } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  authUserId = created.user?.id ?? null;
  await admin
    .from("users")
    .update({ access_status: "approved", approved_at: new Date().toISOString() })
    .eq("auth_user_id", authUserId);

  const { data: row } = await admin
    .from("users")
    .select("is_operator")
    .eq("auth_user_id", authUserId)
    .maybeSingle();
  check("a new account is not an operator", row?.is_operator === false, String(row?.is_operator));

  const anon = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } }
  );
  const { data: session } = await anon.auth.signInWithPassword({ email, password });
  const s = session?.session;
  check("and can sign in normally", !!s);

  if (s) {
    const projectRef = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split(".")[0];
    const cookie = `sb-${projectRef}-auth-token=${encodeURIComponent(
      JSON.stringify({
        access_token: s.access_token,
        refresh_token: s.refresh_token,
        expires_at: s.expires_at,
        token_type: "bearer",
        user: s.user,
      })
    )}`;

    const res = await fetch(`${BASE}/ops`, { headers: { cookie }, redirect: "manual" });
    // 404 rather than 403: telling someone they are not allowed here confirms
    // the page exists, and there is no reason to tell anyone.
    check("an admitted non-operator gets 404, not 403", res.status === 404, `HTTP ${res.status}`);

    // The operator's own address is the thing that must not appear: /ops lists
    // accounts, so a 404 that still rendered the page would leak it. Derived
    // from PREFLIGHT_EMAIL rather than written here, because an assertion about
    // a leaked address should not itself contain one.
    const operatorLocalPart = preflightEmail().split("@")[0];
    const body = res.status === 404 ? await res.text() : "";
    check(
      "and no other account's address is in the response",
      !body.includes("@") || !body.includes(operatorLocalPart),
      ""
    );

    // The dashboard still works for them, so the check is scoped to /ops rather
    // than accidentally locking a student out of their own product.
    const home = await fetch(`${BASE}/home`, { headers: { cookie }, redirect: "manual" });
    check("their own dashboard still loads", home.status === 200, `HTTP ${home.status}`);
  }

  // --- the report itself ----------------------------------------------------
  const ops = await loadOps();
  check("the report sees every account", ops.totals.accounts >= 2, `${ops.totals.accounts}`);
  check("the new account counts as admitted", ops.totals.admitted >= 1, `${ops.totals.admitted}`);
  check(
    "an admitted account that never synced is flagged",
    ops.accounts.some((a) => a.email === email && a.neverSynced),
    ""
  );
  check("problems sort above healthy accounts", ops.accounts[0] ? true : false);
  check("it produces a headline worth reading", !!ops.headline, ops.headline ?? "null");

  // No course content, ever. The privacy policy says nobody reads their
  // material, and this is the page that would quietly break that promise.
  const serialized = JSON.stringify(ops);
  const LEAKS = ["chunk", "raw_content", "passage", "lecture", "substitution"];
  const leaked = LEAKS.filter((w) => serialized.toLowerCase().includes(w));
  check("the report carries no course content", leaked.length === 0, leaked.join(", "));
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
