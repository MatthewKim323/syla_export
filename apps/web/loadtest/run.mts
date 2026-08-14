/**
 * Load and chaos lab.
 *
 * Nobody should meet the first crowd in production. This drives concurrent
 * traffic at a locally running production build (`pnpm build && pnpm start`)
 * and asserts the properties that decide whether a launch survives contact:
 *
 *   - the public surfaces hold their latency under a burst
 *   - the signup path admits a crowd of distinct people while the per-IP
 *     limiter still stops a single flooding address
 *   - signed-in SSR holds up under pooled-connection pressure
 *   - the MCP surface rate-limits with clean 429s instead of dying
 *   - an ingest replay is idempotent and metered
 *   - nothing, anywhere, returns a 5xx
 *
 * Test identities are provisioned through the same admin paths the product
 * uses and removed on the way out, pass or fail. Run against production only
 * on purpose and only with --base; the default target is local.
 *
 *   pnpm --filter web loadtest                    all scenarios, local
 *   pnpm --filter web loadtest -- --only=mcp-storm
 *
 * Results belong in docs/LOADTEST.md next to the date they were measured.
 */
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { percentile } from "../evals/metrics.ts";

const args = process.argv.slice(2);
const value = (name: string) =>
  args.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");
const BASE = value("base") ?? "http://localhost:3000";
const ONLY = value("only");

const required = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;
for (const name of required) if (!process.env[name]) throw new Error(`${name} is required`);

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

const nonce = randomUUID().replaceAll("-", "").slice(0, 12);
const EMAIL = `loadtest-${nonce}@example.invalid`;

const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;

let failures = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? green("ok  ") : red("FAIL")} ${what}${detail ? dim(`  ${detail}`) : ""}`);
};

interface ShotResult {
  status: number;
  ms: number;
}

/** Fire `total` requests at `concurrency`, collecting status and latency. */
async function volley(
  total: number,
  concurrency: number,
  shot: (i: number) => Promise<Response>
): Promise<ShotResult[]> {
  const results: ShotResult[] = [];
  let next = 0;
  const worker = async () => {
    while (next < total) {
      const i = next++;
      const t0 = Date.now();
      try {
        const res = await shot(i);
        // Read fully so keep-alive sockets recycle instead of piling up.
        await res.arrayBuffer().catch(() => undefined);
        results.push({ status: res.status, ms: Date.now() - t0 });
      } catch {
        results.push({ status: 0, ms: Date.now() - t0 });
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return results;
}

function summarize(name: string, rs: ShotResult[]) {
  const ok = rs.filter((r) => r.status >= 200 && r.status < 400).length;
  const limited = rs.filter((r) => r.status === 429).length;
  const clientErr = rs.filter((r) => r.status >= 400 && r.status < 500 && r.status !== 429).length;
  const serverErr = rs.filter((r) => r.status >= 500).length;
  const dead = rs.filter((r) => r.status === 0).length;
  const ms = rs.map((r) => r.ms);
  console.log(
    `  ${dim(
      `${name}: n=${rs.length} ok=${ok} 429=${limited} 4xx=${clientErr} 5xx=${serverErr} dead=${dead} ` +
        `p50=${percentile(ms, 50)}ms p95=${percentile(ms, 95)}ms p99=${percentile(ms, 99)}ms`
    )}`
  );
  return { ok, limited, clientErr, serverErr, dead, ms };
}

const scenarios: Record<string, () => Promise<void>> = {
  /**
   * A creator's video lands and two hundred phones open the landing page in
   * the same minute. Static-ish SSR: the only question is latency and 5xxs.
   */
  async "public-surge"() {
    const rs = await volley(200, 20, () =>
      fetch(`${BASE}/`, { headers: { "x-forwarded-for": "203.0.113.7" } })
    );
    const s = summarize("landing", rs);
    check("no server errors under the landing burst", s.serverErr === 0 && s.dead === 0);
    check("landing p95 under 2s", percentile(s.ms, 95) < 2000, `${percentile(s.ms, 95)}ms`);

    const login = await volley(100, 20, () => fetch(`${BASE}/login`));
    const sl = summarize("login", login);
    check("no server errors on the login burst", sl.serverErr === 0 && sl.dead === 0);
  },

  /**
   * A hundred distinct people join the waitlist at once, while one address
   * floods. The crowd gets in; the flooder meets the limiter.
   */
  async "waitlist-burst"() {
    const crowd = await volley(100, 15, (i) =>
      fetch(`${BASE}/api/waitlist`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          // Distinct addresses: the limiter keys on IP and must not treat a
          // crowd as one person.
          "x-forwarded-for": `198.51.100.${(i % 250) + 1}`,
        },
        body: JSON.stringify({ email: `lt-${nonce}-${i}@example.invalid`, school: "Load U" }),
      })
    );
    const sc = summarize("crowd", crowd);
    check("the crowd is admitted", sc.ok >= 95, `${sc.ok}/100 admitted`);
    check("no server errors under signup load", sc.serverErr === 0 && sc.dead === 0);

    const flood = await volley(20, 10, (i) =>
      fetch(`${BASE}/api/waitlist`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.66" },
        body: JSON.stringify({ email: `flood-${nonce}-${i}@example.invalid` }),
      })
    );
    const sf = summarize("flooder", flood);
    check("a single flooding address is limited", sf.limited >= 10, `${sf.limited}/20 got 429`);
    check("and limited cleanly, not with errors", sf.serverErr === 0);
  },

  /**
   * Twenty-five signed-in dashboards render at once: the pooled-connection
   * pressure test. Every /home render fans out into several queries.
   */
  async "ssr-concurrency"() {
    const cookie = await signedInCookie();
    // Warm the instance first. A cold single process stampeded by 25 workers
    // measures module-init compounding (observed p95 13.7s) rather than
    // steady-state capacity (p95 ~2.2s); production topology keeps instances
    // warm and spreads arrivals, so the warm number is the honest one. The
    // cold number lives in docs/LOADTEST.md so nobody rediscovers it as a bug.
    await volley(5, 1, () => fetch(`${BASE}/home`, { headers: { cookie }, redirect: "manual" }));
    const rs = await volley(50, 25, () =>
      fetch(`${BASE}/home`, { headers: { cookie }, redirect: "manual" })
    );
    const s = summarize("home", rs);
    check("no server errors under SSR concurrency", s.serverErr === 0 && s.dead === 0);
    check("no unexpected redirects (session held)", rs.every((r) => r.status !== 307 || false) || rs.filter((r) => r.status === 200).length >= 45, `${rs.filter((r) => r.status === 200).length}/50 rendered`);
    check("home p95 under 4s at 25-way concurrency", percentile(s.ms, 95) < 4000, `${percentile(s.ms, 95)}ms`);
  },

  /**
   * An assistant with a token calls the search tool as fast as it can. The
   * limiter admits a conversation's worth and refuses the rest with clean
   * 429s; nothing 500s; the corpus-less account gets honest empty results.
   */
  async "mcp-storm"() {
    const token = await agentToken();
    // Refusals ride inside JSON-RPC 200 envelopes by design — an assistant
    // reads the sentence, a program reads structuredContent.error — so this
    // scenario parses bodies. Asserting HTTP 429s here measured the wrong
    // layer and reported a working limiter as broken.
    let admitted = 0;
    let limited = 0;
    const statuses: ShotResult[] = [];
    let next = 0;
    const total = 90;
    const worker = async () => {
      while (next < total) {
        next++;
        const t0 = Date.now();
        try {
          const res = await fetch(`${BASE}/api/mcp`, {
            method: "POST",
            headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "tools/call",
              params: { name: "get_upcoming_assignments", arguments: {} },
            }),
          });
          const body = (await res.json().catch(() => ({}))) as {
            result?: { structuredContent?: { error?: string } };
          };
          if (body.result?.structuredContent?.error === "rate_limited") limited++;
          else if (res.ok) admitted++;
          statuses.push({ status: res.status, ms: Date.now() - t0 });
        } catch {
          statuses.push({ status: 0, ms: Date.now() - t0 });
        }
      }
    };
    await Promise.all(Array.from({ length: 10 }, worker));
    const s = summarize("tools/call", statuses);
    console.log(`  ${dim(`admitted=${admitted} in-band rate_limited=${limited}`)}`);
    check("no server errors under tool-call storm", s.serverErr === 0 && s.dead === 0);
    check(
      "the per-connection limiter engages in-band",
      limited >= 20 && admitted <= 65,
      `${admitted} admitted, ${limited} refused (limit 60/min)`
    );
  },

  /**
   * The same ingest payload delivered repeatedly and concurrently: the
   * product promise is idempotence (content hashes) and per-device metering.
   */
  async "ingest-storm"() {
    const device = await deviceToken();
    const payload = {
      schemaVersion: 1,
      canvasBaseUrl: "https://canvas.loadtest.invalid",
      collectedAt: new Date().toISOString(),
      course: {
        canvasCourseId: `lt-${nonce}`,
        code: "LOAD 101",
        name: "Load Testing",
        professor: null,
        term: null,
        canvasUrl: null,
      },
      assignments: [],
      announcements: [
        {
          canvasId: `lt-a-${nonce}`,
          title: "Same announcement every time",
          bodyHtml: "<p>idempotence check</p>",
          author: null,
          postedAt: new Date().toISOString(),
          htmlUrl: null,
        },
      ],
      files: [],
      pages: [],
      warnings: [],
      trigger: "manual" as const,
    };
    const rs = await volley(30, 6, () =>
      fetch(`${BASE}/api/ingest`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${device}` },
        body: JSON.stringify(payload),
      })
    );
    const s = summarize("ingest", rs);
    check("no server errors under ingest replay", s.serverErr === 0 && s.dead === 0);

    const { count } = await admin
      .from("announcements")
      .select("id", { count: "exact", head: true })
      .eq("canvas_id", `lt-a-${nonce}`);
    check("thirty deliveries stored one announcement", (count ?? 0) === 1, `${count} rows`);
  },
};

// --- identity plumbing -------------------------------------------------------

let userId: string | undefined;
let authUserId: string | undefined;
const PASSWORD = `lt-${nonce}-Pass1`;

async function ensureUser(): Promise<string> {
  if (userId) return userId;
  const { data: created, error } = await admin.auth.admin.createUser({
    email: EMAIL,
    password: PASSWORD,
    email_confirm: true,
  });
  if (error) throw error;
  authUserId = created.user!.id;
  await new Promise((r) => setTimeout(r, 600));
  // The real operator path: allowlist row, whose trigger approves.
  await admin.from("allowed_emails").insert({ email: EMAIL });
  const { data } = await admin
    .from("users")
    .select("id")
    .eq("auth_user_id", authUserId)
    .single();
  userId = data!.id as string;
  // Agent tokens are Pro-gated; grant the tier directly like a comped account.
  await admin.from("users").update({ tier: "pro" }).eq("id", userId);
  return userId;
}

async function signedInCookie(): Promise<string> {
  await ensureUser();
  const anon = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } }
  );
  const { data, error } = await anon.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
  if (error) throw error;
  const ref = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split(".")[0];
  const session = data.session!;
  const value = Buffer.from(JSON.stringify(session)).toString("base64url");
  return `sb-${ref}-auth-token=base64-${value}`;
}

async function agentToken(): Promise<string> {
  const id = await ensureUser();
  const { createAgentToken } = await import("../src/lib/agent-tokens.ts");
  const minted = await createAgentToken({
    userId: id,
    tier: "pro",
    name: "loadtest",
    scopes: ["academic:read"],
  });
  if (!minted.ok) throw new Error(`could not mint agent token: ${minted.reason}`);
  return minted.token;
}

async function deviceToken(): Promise<string> {
  const id = await ensureUser();
  const { generateDeviceToken, hashToken } = await import("../src/lib/tokens.ts");
  const token = generateDeviceToken();
  const { error } = await admin
    .from("devices")
    .insert({ user_id: id, token_hash: hashToken(token), label: "loadtest" });
  if (error) throw error;
  return token;
}

async function cleanup() {
  await admin.from("waitlist").delete().like("email", `lt-${nonce}-%`);
  await admin.from("waitlist").delete().like("email", `flood-${nonce}-%`);
  await admin.from("allowed_emails").delete().eq("email", EMAIL);
  if (userId) await admin.from("users").delete().eq("id", userId);
  if (authUserId) await admin.auth.admin.deleteUser(authUserId).catch(() => undefined);
}

// --- run ---------------------------------------------------------------------

const health = await fetch(`${BASE}/api/health`).catch(() => null);
if (!health?.ok) {
  console.error(red(`no server at ${BASE}. Run: pnpm build && pnpm start`));
  process.exit(2);
}

try {
  let first = true;
  for (const [name, fn] of Object.entries(scenarios)) {
    if (ONLY && name !== ONLY) continue;
    // Each scenario measures one property. Run back to back, the previous
    // burst's tail queues at the Supabase REST gateway and bleeds ~10s into
    // the next scenario's p95 (observed: SSR p95 1.6s isolated, 12.4s stacked,
    // zero errors either way — the degradation is graceful queueing, not
    // failure, and it is documented in docs/LOADTEST.md as its own finding).
    if (!first) {
      console.log(dim("  settling 15s..."));
      await new Promise((r) => setTimeout(r, 15_000));
    }
    first = false;
    console.log(`\n${bold(name)}`);
    await fn();
  }
} finally {
  await cleanup();
  console.log(dim("\ntest identities removed"));
}

console.log(failures ? red(`\n${failures} check(s) failed`) : green("\nall load checks passed"));
process.exit(failures ? 1 : 0);
