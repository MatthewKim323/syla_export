import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * OAuth 2.1 for the MCP server.
 *
 * The shape MCP clients expect: dynamic client registration, an authorization
 * code flow with PKCE, and bearer tokens on the resource. Claude and ChatGPT
 * both discover all of it from metadata rather than being configured.
 *
 * OAuth 2.1 differs from 2.0 in ways that matter here, and each is enforced
 * rather than assumed:
 *
 *   - PKCE is mandatory, and only S256. 'plain' is still in the spec and is
 *     worth nothing against anyone who can see the request.
 *   - The implicit grant is gone. Tokens are never returned from a redirect.
 *   - Redirect URIs match exactly. No prefix or wildcard matching, which is
 *     where open redirects come from.
 *   - Refresh tokens rotate for public clients.
 *
 * Every credential is stored as a sha256 hash. A database dump must not be
 * enough to impersonate a student's assistant.
 */

export const SCOPES = ["read"] as const;
export const DEFAULT_SCOPE = "read";

/** Short, because a code is exchanged within seconds of being issued. */
const CODE_TTL_MS = 5 * 60 * 1000;
const ACCESS_TTL_MS = 60 * 60 * 1000;
const REFRESH_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export const hash = (v: string) => createHash("sha256").update(v).digest("hex");

const opaque = (prefix: string) => `${prefix}_${randomBytes(32).toString("base64url")}`;

/** Constant-time compare of two hex digests. */
export function sameHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

/**
 * Verify a PKCE code_verifier against the stored challenge.
 *
 * S256 only. Accepting 'plain' would let anyone who intercepted the
 * authorization request complete the exchange, which is the entire attack PKCE
 * exists to stop.
 */
export function verifyPkce(verifier: string, challenge: string, method: string): boolean {
  if (method !== "S256") return false;
  if (verifier.length < 43 || verifier.length > 128) return false;
  const computed = createHash("sha256").update(verifier).digest("base64url");
  return computed === challenge;
}

export interface RegisteredClient {
  clientId: string;
  clientName: string | null;
  redirectUris: string[];
  isPublic: boolean;
}

export async function registerClient(input: {
  clientName?: string | null;
  redirectUris: string[];
  tokenEndpointAuthMethod?: string;
}): Promise<{ client: RegisteredClient; clientSecret: string | null }> {
  const admin = createAdminClient();
  const clientId = opaque("syla_client");

  // Public clients (PKCE, no secret) are what MCP clients are. A secret is
  // issued only if one is explicitly asked for, since a secret that cannot be
  // kept is worse than none: it implies a guarantee it does not provide.
  const isPublic = (input.tokenEndpointAuthMethod ?? "none") === "none";
  const clientSecret = isPublic ? null : opaque("syla_cs");

  const { error } = await admin.from("oauth_clients").insert({
    client_id: clientId,
    client_secret_hash: clientSecret ? hash(clientSecret) : null,
    client_name: input.clientName ?? null,
    redirect_uris: input.redirectUris,
    token_endpoint_auth_method: isPublic ? "none" : "client_secret_post",
  });
  if (error) throw new Error(`could not register client: ${error.message}`);

  return {
    client: {
      clientId,
      clientName: input.clientName ?? null,
      redirectUris: input.redirectUris,
      isPublic,
    },
    clientSecret,
  };
}

export async function getClient(clientId: string): Promise<{
  clientId: string;
  clientName: string | null;
  redirectUris: string[];
  clientSecretHash: string | null;
} | null> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("oauth_clients")
    .select("client_id, client_name, redirect_uris, client_secret_hash")
    .eq("client_id", clientId)
    .maybeSingle();
  if (!data) return null;
  return {
    clientId: data.client_id as string,
    clientName: data.client_name as string | null,
    redirectUris: (data.redirect_uris as string[]) ?? [],
    clientSecretHash: data.client_secret_hash as string | null,
  };
}

/**
 * Exact string match, deliberately.
 *
 * Prefix and wildcard matching is how open redirects happen: a client
 * registering `https://evil.example` alongside a legitimate URI, or a path
 * prefix that a query string can escape. The client registered these URIs; it
 * can send one of them back verbatim.
 */
export function redirectUriAllowed(uri: string, registered: string[]): boolean {
  return registered.includes(uri);
}

export async function issueAuthCode(input: {
  clientId: string;
  userId: string;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  scope: string;
}): Promise<string> {
  const admin = createAdminClient();
  const code = opaque("syla_code");
  const { error } = await admin.from("oauth_auth_codes").insert({
    code_hash: hash(code),
    client_id: input.clientId,
    user_id: input.userId,
    redirect_uri: input.redirectUri,
    code_challenge: input.codeChallenge,
    code_challenge_method: input.codeChallengeMethod,
    scope: input.scope,
    expires_at: new Date(Date.now() + CODE_TTL_MS).toISOString(),
  });
  if (error) throw new Error(`could not issue code: ${error.message}`);
  return code;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scope: string;
}

async function mintTokens(input: {
  clientId: string;
  userId: string;
  scope: string;
  parentRefreshId?: string | null;
}): Promise<TokenPair> {
  const admin = createAdminClient();
  const accessToken = opaque("syla_at");
  const refreshToken = opaque("syla_rt");

  const { data: refreshRow, error: refreshError } = await admin
    .from("oauth_tokens")
    .insert({
      token_hash: hash(refreshToken),
      kind: "refresh",
      client_id: input.clientId,
      user_id: input.userId,
      scope: input.scope,
      parent_id: input.parentRefreshId ?? null,
      expires_at: new Date(Date.now() + REFRESH_TTL_MS).toISOString(),
    })
    .select("id")
    .single();
  if (refreshError) throw new Error(`could not mint refresh token: ${refreshError.message}`);

  const { error: accessError } = await admin.from("oauth_tokens").insert({
    token_hash: hash(accessToken),
    kind: "access",
    client_id: input.clientId,
    user_id: input.userId,
    scope: input.scope,
    parent_id: refreshRow!.id,
    expires_at: new Date(Date.now() + ACCESS_TTL_MS).toISOString(),
  });
  if (accessError) throw new Error(`could not mint access token: ${accessError.message}`);

  return {
    accessToken,
    refreshToken,
    expiresIn: Math.floor(ACCESS_TTL_MS / 1000),
    scope: input.scope,
  };
}

/**
 * Exchange an authorization code.
 *
 * The code is marked used before anything is minted. A code that is presented
 * twice is either a bug or an attacker replaying an intercepted redirect, and
 * both deserve the same answer.
 */
export async function exchangeCode(input: {
  code: string;
  clientId: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<{ tokens: TokenPair } | { error: string; description: string }> {
  const admin = createAdminClient();

  const { data: row } = await admin
    .from("oauth_auth_codes")
    .select("id, client_id, user_id, redirect_uri, code_challenge, code_challenge_method, scope, expires_at, used_at")
    .eq("code_hash", hash(input.code))
    .maybeSingle();

  if (!row) return { error: "invalid_grant", description: "unknown code" };
  if (row.used_at) return { error: "invalid_grant", description: "code already used" };
  if (new Date(row.expires_at as string).getTime() < Date.now()) {
    return { error: "invalid_grant", description: "code expired" };
  }
  if (row.client_id !== input.clientId) {
    return { error: "invalid_grant", description: "code was issued to another client" };
  }
  // Must match the URI the code was bound to, not merely a registered one.
  if (row.redirect_uri !== input.redirectUri) {
    return { error: "invalid_grant", description: "redirect_uri does not match" };
  }
  if (
    !verifyPkce(
      input.codeVerifier,
      row.code_challenge as string,
      row.code_challenge_method as string
    )
  ) {
    return { error: "invalid_grant", description: "PKCE verification failed" };
  }

  const { data: claimed } = await admin
    .from("oauth_auth_codes")
    .update({ used_at: new Date().toISOString() })
    .eq("id", row.id)
    .is("used_at", null)
    .select("id");
  // Lost the race against a concurrent exchange of the same code.
  if (!claimed?.length) return { error: "invalid_grant", description: "code already used" };

  const tokens = await mintTokens({
    clientId: input.clientId,
    userId: row.user_id as string,
    scope: row.scope as string,
  });
  return { tokens };
}

/**
 * Rotate a refresh token.
 *
 * The presented token is revoked and a new pair issued. Reuse of an already
 * rotated token is treated as theft: the entire chain descending from it is
 * revoked, because either the client or an attacker has a copy and there is no
 * way to tell which.
 */
export async function refresh(input: {
  refreshToken: string;
  clientId: string;
}): Promise<{ tokens: TokenPair } | { error: string; description: string }> {
  const admin = createAdminClient();

  const { data: row } = await admin
    .from("oauth_tokens")
    .select("id, client_id, user_id, scope, expires_at, revoked_at, parent_id")
    .eq("token_hash", hash(input.refreshToken))
    .eq("kind", "refresh")
    .maybeSingle();

  if (!row) return { error: "invalid_grant", description: "unknown refresh token" };
  if (row.client_id !== input.clientId) {
    return { error: "invalid_grant", description: "token belongs to another client" };
  }

  if (row.revoked_at) {
    // Replay of a rotated token. Revoke everything for this client and user:
    // one of the two holders is an attacker and we cannot tell which.
    await admin
      .from("oauth_tokens")
      .update({ revoked_at: new Date().toISOString() })
      .eq("user_id", row.user_id)
      .eq("client_id", row.client_id)
      .is("revoked_at", null);
    return { error: "invalid_grant", description: "refresh token reuse detected" };
  }

  if (row.expires_at && new Date(row.expires_at as string).getTime() < Date.now()) {
    return { error: "invalid_grant", description: "refresh token expired" };
  }

  await admin
    .from("oauth_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", row.id);

  const tokens = await mintTokens({
    clientId: row.client_id as string,
    userId: row.user_id as string,
    scope: row.scope as string,
    parentRefreshId: row.id as string,
  });
  return { tokens };
}

/** Resolve a bearer access token to a user. Null for anything not currently valid. */
export async function resolveAccessToken(
  token: string
): Promise<{ userId: string; clientId: string; scope: string } | null> {
  if (!token || token.length < 20) return null;
  const admin = createAdminClient();

  const { data } = await admin
    .from("oauth_tokens")
    .select("id, user_id, client_id, scope, expires_at, revoked_at")
    .eq("token_hash", hash(token))
    .eq("kind", "access")
    .maybeSingle();

  if (!data || data.revoked_at) return null;
  if (data.expires_at && new Date(data.expires_at as string).getTime() < Date.now()) return null;

  // Best effort: a failure here must not deny an otherwise valid request.
  void admin
    .from("oauth_tokens")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", data.id)
    .then(() => undefined);

  return {
    userId: data.user_id as string,
    clientId: data.client_id as string,
    scope: data.scope as string,
  };
}
