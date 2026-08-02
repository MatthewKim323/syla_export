import { NextResponse, type NextRequest } from "next/server";

/**
 * Protected Resource Metadata (RFC 9728).
 *
 * Points a client from the MCP endpoint to the authorization server that
 * guards it. The 401 from /api/mcp names this document in its WWW-Authenticate
 * header, which is how a client that has never seen Syla before finds out where
 * to send the student.
 */
export async function GET(request: NextRequest) {
  const origin = new URL(request.url).origin;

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
