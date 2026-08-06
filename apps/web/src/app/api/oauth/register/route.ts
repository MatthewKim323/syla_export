import { NextResponse, type NextRequest } from "next/server";
import { registerClient } from "@/lib/oauth";
import { rateLimit } from "@/lib/rate-limit";

/**
 * Dynamic Client Registration (RFC 7591).
 *
 * Open by design: Claude and ChatGPT register themselves the first time a
 * student connects, and neither will accept a manually provisioned client id.
 * Registration grants nothing on its own. A client can only ever reach data a
 * student has separately signed in and approved, so the value of a stolen
 * client id is zero.
 *
 * Rate limited because it is unauthenticated and writes a row.
 */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(request: NextRequest) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const gate = rateLimit(`oauth-register:${ip}`, 20, 60 * 60 * 1000);
  if (!gate.allowed) {
    return NextResponse.json(
      { error: "too_many_requests" },
      { status: 429, headers: { ...CORS, "Retry-After": String(gate.retryAfterSeconds) } }
    );
  }

  const body = await request.json().catch(() => null);
  const redirectUris: unknown = body?.redirect_uris;

  if (!Array.isArray(redirectUris) || !redirectUris.length || redirectUris.length > 10) {
    return NextResponse.json(
      { error: "invalid_client_metadata", error_description: "redirect_uris is required" },
      { status: 400, headers: CORS }
    );
  }

  // Every redirect target must be an absolute https URL, or localhost for a
  // client being developed. A relative or javascript: URI here would become an
  // open redirect the moment it is echoed back.
  const uris = redirectUris.map(String);
  for (const uri of uris) {
    if (uri.length > 2048) {
      return NextResponse.json(
        { error: "invalid_redirect_uri", error_description: "redirect URI is too long" },
        { status: 400, headers: CORS }
      );
    }
    let parsed: URL;
    try {
      parsed = new URL(uri);
    } catch {
      return NextResponse.json(
        { error: "invalid_redirect_uri", error_description: `not a URL: ${uri}` },
        { status: 400, headers: CORS }
      );
    }
    const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (parsed.protocol !== "https:" && !isLocal) {
      return NextResponse.json(
        { error: "invalid_redirect_uri", error_description: `must be https: ${uri}` },
        { status: 400, headers: CORS }
      );
    }
  }

  const authMethod =
    typeof body?.token_endpoint_auth_method === "string"
      ? body.token_endpoint_auth_method
      : "none";
  if (authMethod !== "none" && authMethod !== "client_secret_post") {
    return NextResponse.json(
      {
        error: "invalid_client_metadata",
        error_description: "token_endpoint_auth_method must be none or client_secret_post",
      },
      { status: 400, headers: CORS }
    );
  }

  const { client, clientSecret } = await registerClient({
    clientName: typeof body?.client_name === "string" ? body.client_name.slice(0, 120) : null,
    redirectUris: uris,
    tokenEndpointAuthMethod: authMethod,
  });

  return NextResponse.json(
    {
      client_id: client.clientId,
      ...(clientSecret ? { client_secret: clientSecret } : {}),
      client_name: client.clientName,
      redirect_uris: client.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: client.isPublic ? "none" : "client_secret_post",
    },
    { status: 201, headers: CORS }
  );
}
