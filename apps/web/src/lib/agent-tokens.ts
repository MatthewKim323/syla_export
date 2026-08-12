import "server-only";
import { randomBytes } from "node:crypto";
import { limitsFor, parseScopes, serializeScopes, type Scope, type Tier } from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashToken } from "@/lib/tokens";
import { report } from "@/lib/observe";

/**
 * Credentials a student's own agent holds.
 *
 * Everything here mirrors how device tokens and OAuth tokens already work in
 * this codebase, deliberately: hashed at rest, resolved by hash against a
 * unique index, entitlement re-read per request rather than baked in at
 * creation. Somebody auditing Syla's credential handling should find one
 * pattern repeated, not four variations to check individually.
 *
 * The prefix is `syla_pat_` and it is not decoration. GitHub's secret scanning
 * and every leaked-credential scanner works on recognisable prefixes, and a
 * token that looks like random base64 in a public commit is a token nobody
 * notices until it is used.
 */

const PREFIX = "syla_pat_";

/** 32 bytes. The same entropy as every other credential Syla issues. */
export function generateAgentToken(): string {
  return `${PREFIX}${randomBytes(32).toString("base64url")}`;
}

/**
 * A year, unless the student picks shorter.
 *
 * Long enough that a token is not a chore, short enough that an abandoned
 * script's credential eventually stops working on its own. An academic year is
 * also the natural unit here: a student who graduates stops rotating anything.
 */
export const DEFAULT_EXPIRY_DAYS = 365;
export const MAX_EXPIRY_DAYS = 365;

export interface AgentTokenRow {
  id: string;
  name: string;
  scopes: Scope[];
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
  revokedAt: string | null;
  /** Derived, so the dashboard does not have to reimplement the same comparison. */
  expired: boolean;
}

export interface AgentIdentity {
  tokenId: string;
  userId: string;
  name: string;
  scopes: Set<Scope>;
}

/**
 * How many tokens one account may hold at once.
 *
 * Not a monetisation lever. It bounds the damage of a compromised session:
 * somebody who steals a browser session should not be able to quietly mint
 * fifty long-lived credentials, and a student who genuinely needs more than
 * this has a different problem.
 */
export const MAX_TOKENS_PER_ACCOUNT = 10;

/**
 * Mint a token. The plaintext is returned exactly once and never stored.
 *
 * Pro and above, checked here rather than only in the route, so a second
 * caller added later cannot skip the entitlement by accident.
 */
export async function createAgentToken(input: {
  userId: string;
  tier: Tier;
  name: string;
  scopes: Scope[];
  expiryDays?: number;
}): Promise<
  | { ok: true; token: string; row: AgentTokenRow }
  | { ok: false; reason: "requires_pro" | "too_many" | "invalid" | "failed" }
> {
  // Agent access is a paid capability. Free keeps its single assistant
  // connection so the core loop is still demonstrable without paying.
  if (limitsFor(input.tier).llmIntegrations <= 1) return { ok: false, reason: "requires_pro" };

  const name = input.name.trim().slice(0, 60);
  if (!name) return { ok: false, reason: "invalid" };
  if (!input.scopes.length) return { ok: false, reason: "invalid" };

  const admin = createAdminClient();

  const { count } = await admin
    .from("agent_tokens")
    .select("id", { count: "exact", head: true })
    .eq("user_id", input.userId)
    .is("revoked_at", null);
  if ((count ?? 0) >= MAX_TOKENS_PER_ACCOUNT) return { ok: false, reason: "too_many" };

  const days = Math.min(Math.max(input.expiryDays ?? DEFAULT_EXPIRY_DAYS, 1), MAX_EXPIRY_DAYS);
  const token = generateAgentToken();

  const { data, error } = await admin
    .from("agent_tokens")
    .insert({
      user_id: input.userId,
      name,
      token_hash: hashToken(token),
      scopes: serializeScopes(input.scopes),
      expires_at: new Date(Date.now() + days * 86_400_000).toISOString(),
    })
    .select("id, name, scopes, created_at, last_used_at, expires_at, revoked_at")
    .single();

  if (error || !data) {
    report(error, { code: "agent_token_create_failed", userId: input.userId });
    return { ok: false, reason: "failed" };
  }

  return { ok: true, token, row: toRow(data) };
}

/**
 * Resolve a bearer token to an agent, or null.
 *
 * Null for every reason a token might not work: unknown, revoked, expired, or
 * belonging to an account that is no longer admitted. The caller gets one
 * answer and cannot accidentally treat "expired" as "fine".
 *
 * Entitlement is re-read here rather than trusted from the row, matching every
 * other credential path, so a downgrade or a ban takes effect on the next
 * request instead of whenever the token happens to expire.
 */
export async function resolveAgentToken(token: string): Promise<AgentIdentity | null> {
  if (!token.startsWith(PREFIX)) return null;

  const admin = createAdminClient();
  const { data } = await admin
    .from("agent_tokens")
    .select("id, user_id, name, scopes, expires_at, revoked_at, users!inner(access_status, tier)")
    .eq("token_hash", hashToken(token))
    .maybeSingle();

  if (!data || data.revoked_at) return null;
  if (new Date(data.expires_at as string).getTime() < Date.now()) return null;

  // PostgREST types an embedded to-one relation as an array. Normalise both.
  const owner = data.users as unknown;
  const account = (Array.isArray(owner) ? owner[0] : owner) as
    | { access_status?: string; tier?: string }
    | null;

  if (account?.access_status !== "approved") return null;
  // Authentication is not entitlement. A Pro student who cancels keeps a valid
  // token and loses the capability it was issued for.
  if (limitsFor((account?.tier ?? "free") as Tier).llmIntegrations <= 1) return null;

  // Fire and forget: a failed heartbeat must never fail the request it belongs
  // to. Powers "last used" in the dashboard, which is how somebody works out
  // which of their tokens is the dead one.
  void admin
    .from("agent_tokens")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", data.id)
    .then(() => undefined);

  return {
    tokenId: data.id as string,
    userId: data.user_id as string,
    name: data.name as string,
    scopes: parseScopes(data.scopes as string),
  };
}

export async function listAgentTokens(userId: string): Promise<AgentTokenRow[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("agent_tokens")
    .select("id, name, scopes, created_at, last_used_at, expires_at, revoked_at")
    .eq("user_id", userId)
    .is("revoked_at", null)
    .order("created_at", { ascending: false });

  return (data ?? []).map(toRow);
}

/**
 * Revoke one token.
 *
 * Scoped by user in the same statement, which is what stops a guessed uuid
 * revoking somebody else's agent. Marked rather than deleted so the activity
 * log it produced still has a name to point at.
 */
export async function revokeAgentToken(userId: string, tokenId: string): Promise<boolean> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("agent_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", tokenId)
    .eq("user_id", userId)
    .is("revoked_at", null)
    .select("id");
  return Boolean(data?.length);
}

function toRow(data: Record<string, unknown>): AgentTokenRow {
  const expiresAt = data.expires_at as string;
  return {
    id: data.id as string,
    name: data.name as string,
    scopes: [...parseScopes(data.scopes as string)],
    createdAt: data.created_at as string,
    lastUsedAt: (data.last_used_at as string | null) ?? null,
    expiresAt,
    revokedAt: (data.revoked_at as string | null) ?? null,
    expired: new Date(expiresAt).getTime() < Date.now(),
  };
}
