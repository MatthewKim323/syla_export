import { NextResponse, type NextRequest } from "next/server";
import { exchangeCode, getClient, hash, refresh, sameHash } from "@/lib/oauth";
import { LIMITS, rateLimit } from "@/lib/rate-limit";

/**
 * Token endpoint.
 *
 * Handles the authorization_code exchange and refresh rotation. Never issues a
 * token from a redirect: OAuth 2.1 removed the implicit grant precisely because
 * a token in a URL fragment leaks the same way the old secret-URL MCP auth did.
 */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

// Errors must not be cached, and a token response never should be.
const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" };

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

function bad(error: string, description: string, status = 400) {
  return NextResponse.json(
    { error, error_description: description },
    { status, headers: { ...CORS, ...NO_STORE } }
  );
}

export async function POST(request: NextRequest) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const gate = rateLimit(`oauth-token:${ip}`, LIMITS.oauthToken.limit, LIMITS.oauthToken.windowMs);
  if (!gate.allowed) {
    return NextResponse.json(
      { error: "too_many_requests" },
      {
        status: 429,
        headers: { ...CORS, ...NO_STORE, "Retry-After": String(gate.retryAfterSeconds) },
      }
    );
  }

  // RFC 6749 requires form encoding here. Some clients send JSON anyway, and
  // refusing them would be correct and useless.
  const contentType = request.headers.get("content-type") ?? "";
  const params: Record<string, string> = {};
  if (contentType.includes("application/json")) {
    const body = await request.json().catch(() => ({}));
    for (const [k, v] of Object.entries(body ?? {})) params[k] = String(v);
  } else {
    const form = await request.formData().catch(() => null);
    if (form) for (const [k, v] of form.entries()) params[k] = String(v);
  }

  // Client credentials may arrive in a Basic header instead of the body.
  const auth = request.headers.get("authorization");
  if (auth?.startsWith("Basic ")) {
    const decoded = Buffer.from(auth.slice(6), "base64").toString("utf8");
    const idx = decoded.indexOf(":");
    if (idx > 0) {
      params.client_id ??= decodeURIComponent(decoded.slice(0, idx));
      params.client_secret ??= decodeURIComponent(decoded.slice(idx + 1));
    }
  }

  const clientId = params.client_id;
  if (!clientId) return bad("invalid_request", "client_id is required");

  const client = await getClient(clientId);
  if (!client) return bad("invalid_client", "unknown client", 401);

  // Confidential clients must prove it. Public clients rely on PKCE, which is
  // checked during the exchange itself.
  if (client.clientSecretHash) {
    const presented = params.client_secret;
    if (!presented || !sameHash(hash(presented), client.clientSecretHash)) {
      return bad("invalid_client", "client authentication failed", 401);
    }
  }

  switch (params.grant_type) {
    case "authorization_code": {
      if (!params.code) return bad("invalid_request", "code is required");
      if (!params.redirect_uri) return bad("invalid_request", "redirect_uri is required");
      if (!params.code_verifier) return bad("invalid_request", "code_verifier is required");

      const result = await exchangeCode({
        code: params.code,
        clientId,
        redirectUri: params.redirect_uri,
        codeVerifier: params.code_verifier,
      });
      if ("error" in result) return bad(result.error, result.description);

      return NextResponse.json(
        {
          access_token: result.tokens.accessToken,
          token_type: "Bearer",
          expires_in: result.tokens.expiresIn,
          refresh_token: result.tokens.refreshToken,
          scope: result.tokens.scope,
        },
        { headers: { ...CORS, ...NO_STORE } }
      );
    }

    case "refresh_token": {
      if (!params.refresh_token) return bad("invalid_request", "refresh_token is required");
      const result = await refresh({ refreshToken: params.refresh_token, clientId });
      if ("error" in result) return bad(result.error, result.description);

      return NextResponse.json(
        {
          access_token: result.tokens.accessToken,
          token_type: "Bearer",
          expires_in: result.tokens.expiresIn,
          refresh_token: result.tokens.refreshToken,
          scope: result.tokens.scope,
        },
        { headers: { ...CORS, ...NO_STORE } }
      );
    }

    default:
      return bad("unsupported_grant_type", `${params.grant_type ?? "none"} is not supported`);
  }
}
