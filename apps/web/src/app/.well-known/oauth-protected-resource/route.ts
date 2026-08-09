import { NextResponse, type NextRequest } from "next/server";
import { canonicalOrigin } from "@/lib/origin";

/**
 * Protected Resource Metadata (RFC 9728).
 *
 * Points a client from the MCP endpoint to the authorization server that
 * guards it. The 401 from /api/mcp names this document in its WWW-Authenticate
 * header, which is how a client that has never seen Syla before finds out where
 * to send the student.
 *
 * `resource` is an identifier, not a route. It has to name the same MCP server
 * no matter which hostname served this document, or a client that discovered
 * Syla through a deployment URL binds its tokens to a resource that is not the
 * product. See `lib/origin.ts`.
 */
export async function GET(request: NextRequest) {
  const origin = canonicalOrigin(request);

  return NextResponse.json(
    {
      resource: `${origin}/api/mcp`,
      authorization_servers: [origin],
      scopes_supported: ["read"],
      bearer_methods_supported: ["header"],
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
