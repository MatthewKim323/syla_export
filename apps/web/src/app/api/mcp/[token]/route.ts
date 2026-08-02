import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashToken } from "@/lib/tokens";
import { CORS, PROTOCOL_VERSION, fail, handleRpc } from "@/lib/mcp/rpc";

/**
 * Legacy MCP endpoint: a per-user secret in the URL path.
 *
 * Superseded by OAuth 2.1 at /api/mcp. Kept because connections made before
 * that landed still point here, and silently breaking a student's assistant is
 * worse than carrying one route. A URL leaks in ways a header does not, so this
 * is on the way out rather than a supported option: /connections offers only
 * the OAuth flow to anyone connecting now.
 */

export const maxDuration = 60;

export { PROTOCOL_VERSION };

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

/**
 * Some clients probe with GET before opening a session. Answer plainly rather
 * than 404ing, which reads as a broken URL during setup.
 */
export async function GET() {
  return NextResponse.json(
    { name: "syla", version: "0.1.0", transport: "streamable-http", methods: ["POST"] },
    { headers: CORS }
  );
}

async function resolveGrant(token: string): Promise<{ userId: string; grantId: string } | null> {
  if (!token || token.length < 32) return null;

  const admin = createAdminClient();
  const { data } = await admin
    .from("mcp_grants")
    .select("id, user_id, revoked_at, users!inner(access_status)")
    .eq("token_hash", hashToken(token))
    .maybeSingle();

  if (!data || data.revoked_at) return null;

  // Same gate as everywhere else: authentication is not entitlement, and a
  // revoked beta account must lose its assistant connections too.
  const owner = data.users as unknown;
  const status = Array.isArray(owner)
    ? (owner[0] as { access_status?: string } | undefined)?.access_status
    : (owner as { access_status?: string } | null)?.access_status;
  if (status !== "approved") return null;

  void admin
    .from("mcp_grants")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", data.id)
    .then(() => undefined);

  return { userId: data.user_id, grantId: data.id };
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  let body: { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
  try {
    body = await request.json();
  } catch {
    return fail(null, -32700, "Parse error");
  }

  const grant = await resolveGrant(token);
  if (!grant) {
    return fail(
      body.id ?? null,
      -32001,
      "This Syla connection is not valid. Reconnect it from your Syla settings."
    );
  }

  return handleRpc(body, { userId: grant.userId, rateKey: grant.grantId });
}
