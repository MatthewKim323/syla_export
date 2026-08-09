import { NextResponse, type NextRequest } from "next/server";
import { canonicalOrigin } from "@/lib/origin";

/**
 * Authorization Server Metadata (RFC 8414).
 *
 * MCP clients read this to configure themselves. Nothing about Syla's OAuth is
 * hand-entered by a student: they paste one URL and the client discovers the
 * register, authorize, and token endpoints from here.
 *
 * The issuer is the canonical origin, never the host that happened to serve
 * this response. See `lib/origin.ts`: every Vercel deployment has its own
 * permanent hostname, and deriving identity from the request made each one
 * advertise itself as a separate authorization server.
 */
export async function GET(request: NextRequest) {
  const origin = canonicalOrigin(request);

  return NextResponse.json(
    {
      issuer: origin,
      authorization_endpoint: `${origin}/api/oauth/authorize`,
      token_endpoint: `${origin}/api/oauth/token`,
      registration_endpoint: `${origin}/api/oauth/register`,
      scopes_supported: ["read"],
      response_types_supported: ["code"],
      // No implicit, no password. OAuth 2.1 removes both.
      grant_types_supported: ["authorization_code", "refresh_token"],
      // S256 only. 'plain' is worth nothing against anyone who can see the
      // request, which is precisely the attacker PKCE exists to stop.
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none", "client_secret_post"],
    },
    { headers: { "Cache-Control": "public, max-age=3600", "Access-Control-Allow-Origin": "*" } }
  );
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "*",
    },
  });
}
