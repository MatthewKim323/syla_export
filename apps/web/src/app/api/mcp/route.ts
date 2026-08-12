import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveAccessToken } from "@/lib/oauth";
import { resolveAgentToken } from "@/lib/agent-tokens";
import { canonicalOrigin } from "@/lib/origin";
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

/**
 * Bearer challenge naming where to go next, per RFC 9728.
 *
 * The metadata URL is built from the canonical origin, not the request's, so a
 * client that reached a deployment hostname is sent to the real product's
 * discovery document rather than that deployment's copy of it.
 */
function unauthorized(request: NextRequest, description: string) {
  const origin = canonicalOrigin(request);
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

  const presented = auth.slice(7).trim();

  /*
   * Two kinds of credential reach this endpoint, and they are told apart by
   * prefix rather than by trying one and falling back to the other.
   *
   * An OAuth access token belongs to an assistant the student authorised
   * through a browser. An agent token belongs to a script the student wrote and
   * pasted a credential into. They differ in exactly one way that matters here:
   * the agent token carries an explicit scope set, and the OAuth grant carries
   * the legacy blanket `read`.
   *
   * Everything downstream is identical, because there is one protocol
   * implementation and adding a second way in must not become a second way for
   * the protocol to behave.
   */
  if (presented.startsWith("syla_pat_")) {
    const agent = await resolveAgentToken(presented);
    if (!agent) {
      return unauthorized(request, "This agent token is expired, revoked, or not authorised.");
    }
    return handleRpc(body, {
      userId: agent.userId,
      // Per token, so one runaway script cannot exhaust the budget of another
      // agent belonging to the same student.
      rateKey: `${agent.userId}:agent:${agent.tokenId}`,
      clientId: null,
      scopes: agent.scopes,
      agentTokenId: agent.tokenId,
    });
  }

  const identity = await resolveAccessToken(presented);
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

  /*
   * Metered per student, not per client.
   *
   * This passed `identity.clientId`, which is the registered OAuth client
   * rather than the person. Dynamic client registration does not promise a
   * client per user, and nothing stops ChatGPT or Claude reusing one
   * registration across everybody who connects: the moment they do, every Syla
   * student shares a single sixty-a-minute bucket and one person revising for a
   * midterm rate-limits the rest.
   *
   * The client id stays in the key so a student connecting two assistants gets
   * a bucket each, which is the same shape the legacy secret-URL route already
   * had by metering per grant. The two transports now agree.
   */
  return handleRpc(body, {
    userId: identity.userId,
    rateKey: `${identity.userId}:${identity.clientId}`,
    clientId: identity.clientId,
  });
}
