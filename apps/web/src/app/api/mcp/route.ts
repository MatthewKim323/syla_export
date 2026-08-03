import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveAccessToken } from "@/lib/oauth";
import { CORS, fail, handleRpc } from "@/lib/mcp/rpc";

/**
 * Syla's MCP server, authenticated by OAuth 2.1 bearer token.
 *
 * Streamable HTTP: a single POST speaking JSON-RPC 2.0. Claude and ChatGPT
 * fetch this from their own infrastructure, so it must be publicly reachable
 * and cannot depend on a browser session.
 *
 * The 401 is the interesting part. A client that has never seen Syla starts by
 * calling this with no credential; the WWW-Authenticate header names the
 * protected-resource metadata document, which names the authorization server,
 * which advertises registration, authorize, and token endpoints. That chain is
 * what lets a student paste one URL and have the client configure itself.
 */

export const maxDuration = 60;

/** Bearer challenge naming where to go next, per RFC 9728. */
function unauthorized(request: NextRequest, description: string) {
  const origin = new URL(request.url).origin;
  return NextResponse.json(
    { jsonrpc: "2.0", id: null, error: { code: -32001, message: description } },
    {
      status: 401,
      headers: {
        ...CORS,
        "WWW-Authenticate":
          `Bearer realm="syla", ` +
          `resource_metadata="${origin}/.well-known/oauth-protected-resource", ` +
          `error="invalid_token", error_description="${description}"`,
      },
    }
  );
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function GET(request: NextRequest) {
  // Some clients probe with GET before opening a session. Answering with the
  // challenge is more useful than a description, because it starts discovery.
  const auth = request.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) {
    return unauthorized(request, "Authorization required.");
  }
  return NextResponse.json(
    { name: "syla", version: "0.1.0", transport: "streamable-http", methods: ["POST"] },
    { headers: CORS }
  );
}

export async function POST(request: NextRequest) {
  let body: {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
  };
  try {
    body = await request.json();
  } catch {
    return fail(null, -32700, "Parse error");
  }

  const auth = request.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) {
    return unauthorized(request, "Authorization required.");
  }

  const identity = await resolveAccessToken(auth.slice(7).trim());
  if (!identity) {
    return unauthorized(request, "This access token is expired or revoked.");
  }

  // Authentication is not entitlement. An account that has not been admitted to
  // the beta, or has been removed from it, loses its assistant connections even
  // while holding a technically valid token.
  const admin = createAdminClient();
  const { data: owner } = await admin
    .from("users")
    .select("access_status")
    .eq("id", identity.userId)
    .maybeSingle();
  if (owner?.access_status !== "approved") {
    return unauthorized(request, "This Syla account is not currently admitted.");
  }

  return handleRpc(body, {
    userId: identity.userId,
    rateKey: identity.clientId,
    clientId: identity.clientId,
  });
}
