/**
 * Preflight.
 *
 * One command that exercises every server-side seam a student will touch, in
 * the order they touch it, against a running instance. Built because every
 * piece of Syla had been tested alone and the whole chain never once end to
 * end, which is exactly where the seams break.
 *
 *   pnpm preflight                      against localhost
 *   pnpm preflight --base=https://...   against a deployment
 *
 * HERMETIC BY CONSTRUCTION. It creates its own user, its own course, its own
 * device, and its own OAuth client, and deletes all of it in a finally block.
 * It never reads or writes a real student's data. This is not fastidiousness:
 * earlier in this project a test wrote a probe body over a real lecture PDF and
 * marked it failed, and a preflight that can do that is a liability rather than
 * a safety net.
 *
 * Refuses a non-localhost target without --i-know, because the run creates and
 * deletes rows and a fat-fingered base URL should not be able to do that to
 * production by accident.
 */
import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes } from "node:crypto";
import { limitsFor } from "@syla/core";

const args = process.argv.slice(2);
const value = (n: string) => args.find((a) => a.startsWith(`--${n}=`))?.split("=").slice(1).join("=");
/**
 * Where to run against.
 *
 * The env vars are accepted, not just the flag, because a run that silently
 * targets localhost while the operator believes it is testing production is
 * worse than one that refuses to start: every check passes, and the report says
 * production. That happened. `PREFLIGHT_BASE` matches the other preflight
 * scripts and `BASE` matches what the shell habit reaches for.
 */
const BASE =
  value("base") ?? process.env.PREFLIGHT_BASE ?? process.env.BASE ?? "http://localhost:3000";
const FORCED = args.includes("--i-know");

const local = BASE.includes("localhost") || BASE.includes("127.0.0.1");
if (!local && !FORCED) {
  console.error(
    `\nRefusing to run against ${BASE}.\n\n` +
      `Preflight creates and deletes rows. Pass --i-know if you meant it.\n`
  );
  process.exit(2);
}

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } }
);

const sha = (v: string) => createHash("sha256").update(v).digest("hex");
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;

let failures = 0;
let checks = 0;
function check(what: string, ok: boolean, detail = "") {
  checks++;
  if (!ok) failures++;
  console.log(`  ${ok ? green("ok") : red("FAIL")}  ${what}${detail ? dim(`  ${detail}`) : ""}`);
}
function stage(name: string) {
  console.log(`\n${bold(name)}`);
}

/** Everything created, in reverse order of creation. */
const cleanup: (() => Promise<void>)[] = [];

const TAG = randomBytes(4).toString("hex");
const email = `preflight-${TAG}@example.invalid`;

async function main() {
  stage("0. Spend controls exist");

  /*
   * Checked before anything else, because both of these fail open.
   *
   * The limiter falls back to per-instance counters if `consume_rate_limit` is
   * missing, and the spend guard allows if it cannot read `usage_costs`. Both
   * of those are the right behaviour at runtime, where a database that cannot
   * answer is one that is about to stop the work anyway. Both are catastrophic
   * as a *release* state, because a deployment whose migration never ran looks
   * completely healthy and quietly has no ceiling at all.
   *
   * So the thing this asserts is not that the limiter works. It is that the
   * limiter is not silently degraded.
   */
  const probeKey = `preflight-${TAG}`;
  const { data: limitRows, error: limitError } = await admin.rpc("consume_rate_limit", {
    p_key: probeKey,
    p_limit: 1,
    p_window_ms: 60_000,
  });
  check(
    "the durable rate limiter is installed",
    !limitError && Array.isArray(limitRows) && limitRows.length === 1,
    limitError?.message ?? ""
  );

  if (!limitError) {
    const second = await admin.rpc("consume_rate_limit", {
      p_key: probeKey,
      p_limit: 1,
      p_window_ms: 60_000,
    });
    const refused = (second.data as { allowed: boolean }[] | null)?.[0]?.allowed === false;
    check("and actually refuses past the limit", refused);
    await admin.from("rate_limits").delete().eq("bucket_key", probeKey);
  }

  // A cap of zero would refuse every request; a missing one would refuse none.
  const capsSane = (["free", "pro", "plus"] as const).every(
    (t) => limitsFor(t).monthlySpendCapUsd > 0
  );
  check("every tier declares a spend ceiling", capsSane);

  check(
    "paid inference is switched on",
    process.env.SYLA_DISABLE_PAID_INFERENCE !== "1",
    process.env.SYLA_DISABLE_PAID_INFERENCE === "1" ? "kill switch is ENGAGED" : ""
  );

  stage("1. Account provisioning");
  const { error: allowError } = await admin
    .from("allowed_emails")
    .insert({ email, note: "production preflight" });
  if (allowError) throw new Error(`could not allow test user: ${allowError.message}`);
  cleanup.push(async () => {
    await admin.from("allowed_emails").delete().eq("email", email);
  });

  const { data: user, error: userErr } = await admin
    .from("users")
    .insert({ email, access_status: "approved", tier: "pro" })
    .select("id, access_status")
    .single();
  if (userErr) throw new Error(`could not create test user: ${userErr.message}`);
  const userId = user!.id as string;
  cleanup.push(async () => {
    await admin.from("users").delete().eq("id", userId);
  });
  check(
    "synthetic account created and admitted",
    Boolean(userId) && user.access_status === "approved",
    dim(email)
  );

  // --- 2. device pairing ----------------------------------------------------
  stage("2. Extension device token");
  const deviceToken = `syla_dev_${randomBytes(32).toString("hex")}`;
  const { data: device } = await admin
    .from("devices")
    .insert({ user_id: userId, token_hash: sha(deviceToken), label: "preflight" })
    .select("id")
    .single();
  check("device registered", Boolean(device?.id));

  /*
   * The limiter's own rows are test data too.
   *
   * `rate_limits` has no foreign key to anything, on purpose: it is
   * infrastructure keyed by an opaque string, and making it cascade would mean
   * a counter could be dropped by deleting the thing it was counting. The cost
   * of that choice is that nothing removes these when the run ends, so a
   * hermetic suite that asserts "no test data left behind" was quietly leaving
   * a dozen buckets behind every time it ran.
   *
   * They expire and the function sweeps them eventually. That is not the same
   * as this suite cleaning up after itself.
   *
   * Only the account's own buckets, though. The run also touches two IP-keyed
   * ones (`oauthToken:`, `oauthRegister:`) and those are deliberately left
   * alone: an IP bucket is shared with every other caller from that address, so
   * clearing it would mean anyone able to trigger a preflight can reset their
   * own rate limit. Two stray counters that expire within the minute is the
   * better end of that trade, and this note exists so the next person does not
   * tidy them up.
   */
  cleanup.push(async () => {
    for (const needle of [userId, device?.id].filter(Boolean)) {
      await admin.from("rate_limits").delete().like("bucket_key", `%${needle}%`);
    }
  });

  const me = await fetch(`${BASE}/api/devices/me`, {
    headers: { Authorization: `Bearer ${deviceToken}` },
  });
  const meBody = await me.json().catch(() => ({}));
  check("extension can read its account", me.status === 200 && meBody.email === email, `HTTP ${me.status}`);
  check("and its plan limits", typeof meBody.limits?.activeCourses === "number", JSON.stringify(meBody.limits?.activeCourses));

  // --- 3. ingest ------------------------------------------------------------
  stage("3. Ingest a course");
  const canvasCourseId = `preflight-course-${TAG}`;
  const now = Date.now();
  const iso = (d: number) => new Date(now + d * 86_400_000).toISOString();

  const payload = {
    schemaVersion: 1 as const,
    canvasBaseUrl: "https://canvas.example.edu",
    collectedAt: new Date().toISOString(),
    course: {
      canvasCourseId,
      code: `PRE ${TAG.slice(0, 3).toUpperCase()}`,
      name: "Preflight Economics",
      professor: "Dr Test",
      term: "Preflight Term",
      canvasUrl: "https://canvas.example.edu/courses/1",
    },
    assignments: [
      {
        canvasId: "a1", title: "Problem Set 1", descriptionHtml: "<p>Do the thing</p>",
        dueAt: iso(3), unlockAt: null, lockAt: null, pointsPossible: 100,
        submissionTypes: ["online_upload"], htmlUrl: "https://canvas.example.edu/a/1",
        workflowState: "published", submittedAt: null, score: null, grade: null,
        rubric: null, updatedAtSource: iso(-1),
      },
      {
        canvasId: "a2", title: "Midterm", descriptionHtml: null,
        dueAt: iso(4), unlockAt: null, lockAt: null, pointsPossible: 200,
        submissionTypes: ["on_paper"], htmlUrl: null,
        workflowState: "published", submittedAt: null, score: null, grade: null,
        rubric: null, updatedAtSource: iso(-1),
      },
    ],
    announcements: [
      {
        canvasId: "n1", title: "Welcome to Preflight Economics",
        bodyHtml: "<p>Office hours are Tuesdays at 3pm in Room 200.</p>",
        author: "Dr Test", postedAt: iso(-2), htmlUrl: null,
      },
    ],
    files: [],
    pages: [
      {
        canvasId: "p1", title: "Course Information",
        bodyHtml:
          "<p>Your final grade is 40% midterm, 40% final, and 20% problem sets. " +
          "Elasticity of demand measures how quantity responds to a price change.</p>",
        htmlUrl: null, updatedAtSource: iso(-3),
      },
    ],
    warnings: [],
  };

  const ingest = await fetch(`${BASE}/api/ingest`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${deviceToken}` },
    body: JSON.stringify(payload),
  });
  const ingestBody = await ingest.json().catch(() => ({}));
  check("ingest accepted", ingest.status === 200, `HTTP ${ingest.status} ${JSON.stringify(ingestBody).slice(0, 90)}`);

  const { data: course } = await admin
    .from("courses").select("id").eq("user_id", userId).eq("canvas_course_id", canvasCourseId).maybeSingle();
  check("course stored", Boolean(course?.id));
  const courseId = course?.id as string;

  /*
   * The cadence floor, from both sides.
   *
   * The floor used to live only in the extension's service worker, which is
   * code a student can edit, so Pro's hourly sync and free's twice-daily one
   * were a suggestion. The account above is Pro, so its floor is sixty minutes
   * and the course was synced seconds ago.
   *
   * Both directions are checked because getting either one wrong is a bug that
   * looks like the other one working: a floor that never fires is the old
   * behaviour, and a floor that catches the button is a broken button.
   */
  const reIngest = async (trigger: "scheduled" | "manual") =>
    fetch(`${BASE}/api/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${deviceToken}` },
      body: JSON.stringify({ ...payload, trigger }),
    });

  const tooSoon = await reIngest("scheduled");
  const tooSoonBody = await tooSoon.json().catch(() => ({}));
  check(
    "a scheduled re-sync inside the plan's interval is refused",
    tooSoon.status === 409 && tooSoonBody.error === "sync_not_due",
    `HTTP ${tooSoon.status} ${tooSoonBody.error ?? ""}`
  );
  check(
    "and is told when the next one is due, so it can sleep exactly that long",
    typeof tooSoonBody.nextDueAt === "string" && new Date(tooSoonBody.nextDueAt) > new Date(),
    String(tooSoonBody.nextDueAt)
  );

  const byHand = await reIngest("manual");
  check(
    "but pressing the button still works",
    byHand.status === 200,
    `HTTP ${byHand.status}`
  );

  const count = async (table: string) => {
    const { count: n } = await admin.from(table).select("id", { count: "exact", head: true }).eq("user_id", userId);
    return n ?? 0;
  };
  check("assignments stored", (await count("assignments")) === 2, `${await count("assignments")}`);
  check("announcements stored", (await count("announcements")) === 1);
  check("pages and announcements became artifacts", (await count("artifacts")) >= 2, `${await count("artifacts")}`);

  // --- 4. embedding ---------------------------------------------------------
  stage("4. Chunking and embedding");
  let embedded = 0;
  for (let pass = 0; pass < 10; pass++) {
    const run = await fetch(`${BASE}/api/embed/run`, {
      method: "POST", headers: { Authorization: `Bearer ${deviceToken}` },
    });
    const body = await run.json().catch(() => ({}));
    if (!run.ok) { check("embed run", false, JSON.stringify(body).slice(0, 90)); break; }
    embedded += body.embedded ?? 0;
    if (!body.remaining) break;
    if (!body.embedded && !body.chunksCreated) break;
  }
  const { count: chunkCount } = await admin
    .from("chunks").select("id", { count: "exact", head: true }).eq("user_id", userId);
  check("chunks created from course text", (chunkCount ?? 0) > 0, `${chunkCount} chunks`);
  const { count: embeddedCount } = await admin
    .from("chunks").select("id", { count: "exact", head: true }).eq("user_id", userId).not("embedding", "is", null);
  check("chunks embedded", (embeddedCount ?? 0) > 0, `${embeddedCount} embedded`);

  // --- 5. file upload and plan limits ---------------------------------------
  //
  // The large-file case is here because its absence is what let a real bug
  // ship: bytes used to be POSTed through a serverless function, which Vercel
  // caps at 4.5MB, so every lecture PDF above that was rejected by the platform
  // before our code ran. The extension then called .json() on a plaintext
  // "Request Entity Too Large" and reported `Unexpected token 'R'`. Nothing in
  // the suite covered a file big enough to notice.
  stage("5. File upload and plan limits");

  const { data: bigArtifact } = await admin
    .from("artifacts")
    .insert({
      user_id: userId, course_id: courseId, canvas_id: `preflight-big-${TAG}`,
      kind: "slides", title: "Large Lecture.txt", mime: "text/plain", parse_status: "pending",
    })
    .select("id")
    .single();

  const sendFile = async (artifactId: string, bytes: Uint8Array) => {
    const signRes = await fetch(`${BASE}/api/artifacts/upload-url`, {
      method: "POST",
      headers: { Authorization: `Bearer ${deviceToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ artifactId, byteSize: bytes.length }),
    });
    const signText = await signRes.text();
    let signed: Record<string, unknown> = {};
    let parsedJson = true;
    try { signed = JSON.parse(signText); } catch { parsedJson = false; }
    if (!signRes.ok) return { stage: "sign", status: signRes.status, parsedJson, body: signed };

    const put = await fetch(signed.uploadUrl as string, {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream" },
      // Cast because the DOM lib's BodyInit does not admit a Uint8Array over a
      // generic ArrayBufferLike, which is what TextEncoder returns.
      body: bytes as unknown as BodyInit,
    });
    if (!put.ok) return { stage: "put", status: put.status, parsedJson: true, body: {} };

    const procRes = await fetch(`${BASE}/api/artifacts/process`, {
      method: "POST",
      headers: { Authorization: `Bearer ${deviceToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ artifactId }),
    });
    const procText = await procRes.text();
    let processed: Record<string, unknown> = {};
    let procJson = true;
    try { processed = JSON.parse(procText); } catch { procJson = false; }
    return { stage: "process", status: procRes.status, parsedJson: procJson, body: processed };
  };

  // Well past the 4.5MB function payload ceiling, which is the whole point.
  const bigText = new TextEncoder().encode(
    ("Elasticity of demand measures how quantity responds to price. ".repeat(20) + "\n\n").repeat(4200)
  );
  check("test file exceeds the serverless payload ceiling", bigText.length > 4.5 * 1024 * 1024,
    `${(bigText.length / (1024 * 1024)).toFixed(1)}MB`);

  const big = await sendFile(bigArtifact!.id as string, bigText);
  check("a file larger than 4.5MB uploads and parses", big.status === 200 && big.body.status === "parsed",
    `${big.stage} HTTP ${big.status} ${JSON.stringify(big.body).slice(0, 70)}`);
  check("and produced chunks", Number(big.body.chunks ?? 0) > 0, `${big.body.chunks} chunks`);

  // Re-sending the same bytes must cost nothing.
  const again = await sendFile(bigArtifact!.id as string, bigText);
  check("re-sending an unchanged file is free", again.body.status === "unchanged", JSON.stringify(again.body).slice(0, 60));

  const oversized = await sendFile(bigArtifact!.id as string, new Uint8Array(70 * 1024 * 1024));
  check("a file over the plan ceiling is refused", oversized.status === 413, `HTTP ${oversized.status}`);
  check("and refused as JSON, not as a platform error page", oversized.parsedJson === true,
    oversized.parsedJson ? "" : "unparseable body");
  check("with the ceiling named so the client can explain it",
    typeof oversized.body.limitBytes === "number", JSON.stringify(oversized.body).slice(0, 60));

  // --- 6. OAuth 2.1 ---------------------------------------------------------
  stage("6. OAuth 2.1 and MCP");
  const meta = await fetch(`${BASE}/.well-known/oauth-authorization-server`);
  const metaBody = await meta.json().catch(() => ({}));
  check("discovery is public", meta.status === 200 && Boolean(metaBody.token_endpoint), `HTTP ${meta.status}`);

  const unauth = await fetch(`${BASE}/api/mcp`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
  });
  check("MCP challenges an anonymous caller", unauth.status === 401, `HTTP ${unauth.status}`);
  check("and points at resource metadata", (unauth.headers.get("www-authenticate") ?? "").includes("resource_metadata="));

  const reg = await fetch(`${BASE}/api/oauth/register`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_name: "Preflight", redirect_uris: ["https://example.invalid/cb"] }),
  });
  const client = await reg.json().catch(() => ({}));
  check("client registration works", reg.status === 201 && Boolean(client.client_id), `HTTP ${reg.status}`);
  if (client.client_id) {
    cleanup.push(async () => {
      await admin.from("oauth_clients").delete().eq("client_id", client.client_id);
    });
  }

  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const code = `syla_code_${randomBytes(32).toString("base64url")}`;
  await admin.from("oauth_auth_codes").insert({
    code_hash: sha(code), client_id: client.client_id, user_id: userId,
    redirect_uri: "https://example.invalid/cb", code_challenge: challenge,
    code_challenge_method: "S256", scope: "read",
    expires_at: new Date(Date.now() + 300_000).toISOString(),
  });

  const tok = await fetch(`${BASE}/api/oauth/token`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code", code, client_id: client.client_id,
      redirect_uri: "https://example.invalid/cb", code_verifier: verifier,
    }),
  });
  const tokens = await tok.json().catch(() => ({}));
  check("code exchanges for a bearer token", tok.status === 200 && Boolean(tokens.access_token), `HTTP ${tok.status}`);

  const mcp = async (method: string, params?: object) => {
    const res = await fetch(`${BASE}/api/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens.access_token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    return res.json();
  };

  const tools = await mcp("tools/list");
  const names: string[] = (tools?.result?.tools ?? []).map((t: { name: string }) => t.name);
  check("MCP lists tools over OAuth", names.length > 0, `${names.length} tools`);
  for (const required of ["search", "fetch", "get_upcoming_assignments", "whats_changed", "analyze_workload"]) {
    check(`tool ${required} is advertised`, names.includes(required));
  }

  // --- 7. the student's actual questions ------------------------------------
  stage("7. Answering real questions");
  const unwrap = (r: { result?: { content?: { text?: string }[] } }) => {
    const text = r?.result?.content?.[0]?.text ?? "";
    const m = text.match(/--- BEGIN COURSE DATA ---\n([\s\S]*)\n--- END COURSE DATA ---/);
    try { return JSON.parse(m ? m[1] : text); } catch { return {}; }
  };

  const deadlines = unwrap(await mcp("tools/call", { name: "get_upcoming_assignments", arguments: {} }));
  check(
    "deadlines come from records, not prose",
    JSON.stringify(deadlines).includes("Problem Set 1"),
    JSON.stringify(deadlines).slice(0, 80)
  );

  const search = unwrap(await mcp("tools/call", { name: "search_course_materials", arguments: { query: "how is my grade calculated" } }));
  const passages = search?.passages ?? [];
  check("retrieval returns passages", passages.length > 0, `${passages.length} passages`);
  check("every passage carries a citation", passages.every((p: { citation?: { artifact?: string } }) => Boolean(p.citation?.artifact)));
  check(
    "and finds the grading policy",
    JSON.stringify(passages).includes("40%"),
    JSON.stringify(passages).slice(0, 90)
  );

  const nonsense = unwrap(await mcp("tools/call", { name: "search_course_materials", arguments: { query: "what is the capital of France" } }));
  check("an out-of-scope question returns nothing", (nonsense?.passages ?? []).length === 0, `${(nonsense?.passages ?? []).length} passages`);

  const workload = unwrap(await mcp("tools/call", { name: "analyze_workload", arguments: {} }));
  check("workload analysis runs", Boolean(workload.headline || workload.openItems === 0), String(workload.headline).slice(0, 70));

  const changed = unwrap(await mcp("tools/call", { name: "whats_changed", arguments: { days_back: 7 } }));
  check("change digest runs", typeof changed.windowDays === "number");

  // --- 8. isolation ---------------------------------------------------------
  stage("8. Isolation and revocation");
  const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { data: leaked } = await anon.from("chunks").select("id").limit(1);
  check("anonymous key reads no chunks", (leaked ?? []).length === 0, `${(leaked ?? []).length} rows`);
  const { data: leakedUsers } = await anon.from("users").select("id").limit(1);
  check("anonymous key reads no users", (leakedUsers ?? []).length === 0);

  const revoke = await fetch(`${BASE}/api/devices/me`, {
    method: "DELETE", headers: { Authorization: `Bearer ${deviceToken}` },
  });
  check("device revokes itself", revoke.status === 200, `HTTP ${revoke.status}`);
  const afterRevoke = await fetch(`${BASE}/api/devices/me`, { headers: { Authorization: `Bearer ${deviceToken}` } });
  check("and the token immediately stops working", afterRevoke.status === 401, `HTTP ${afterRevoke.status}`);

  await admin.from("allowed_emails").delete().eq("email", email);
  const afterSuspend = await fetch(`${BASE}/api/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens.access_token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  check(
    "removing an account from the allowlist cuts off its assistants",
    afterSuspend.status === 401,
    `HTTP ${afterSuspend.status}`
  );
  await admin.from("allowed_emails").insert({ email, note: "production preflight" });

  // --- 9. deletion ----------------------------------------------------------
  stage("9. Deletion");
  const before = {
    courses: await count("courses"),
    artifacts: await count("artifacts"),
    chunks: await count("chunks"),
  };
  check("there is data to delete", Object.values(before).every((n) => n > 0), JSON.stringify(before));

  await admin.from("users").delete().eq("id", userId);
  const after = {
    courses: await count("courses"),
    artifacts: await count("artifacts"),
    chunks: await count("chunks"),
    assignments: await count("assignments"),
    announcements: await count("announcements"),
    devices: await count("devices"),
  };
  check("deleting the account cascades everywhere", Object.values(after).every((n) => n === 0), JSON.stringify(after));

  const { data: orphanTokens } = await admin.from("oauth_tokens").select("id").eq("user_id", userId);
  check("and takes its OAuth tokens with it", (orphanTokens ?? []).length === 0, `${(orphanTokens ?? []).length} left`);

  void embedded;
}

const started = Date.now();
console.log(`${bold("Syla preflight")} ${dim(`-> ${BASE}`)}`);

try {
  await main();
} catch (e) {
  failures++;
  console.log(`\n${red("ABORTED")} ${(e as Error).message}`);
} finally {
  // Runs whatever happened. A preflight that leaves rows behind on failure is
  // one nobody runs twice.
  for (const undo of cleanup.reverse()) {
    try {
      await undo();
    } catch (e) {
      console.log(red(`  cleanup failed: ${(e as Error).message}`));
    }
  }
  const { data: stragglers } = await admin.from("users").select("id").eq("email", email);
  check("no test data left behind", (stragglers ?? []).length === 0, `${(stragglers ?? []).length} rows`);
}

const seconds = ((Date.now() - started) / 1000).toFixed(1);
console.log(
  `\n${bold("=".repeat(56))}\n  ${checks} checks in ${seconds}s  ` +
    (failures ? red(`${failures} FAILED`) : green("all passed"))
);
process.exit(failures ? 1 : 0);
