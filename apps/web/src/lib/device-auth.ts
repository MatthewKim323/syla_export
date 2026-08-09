import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashToken } from "@/lib/tokens";
import { LIMITS, rateLimit } from "@/lib/rate-limit";

/**
 * Authenticate a request carrying an extension device token.
 *
 * Lookup is by hash against a unique index, so there is no secret comparison in
 * application code to get wrong. A revoked device simply has no row.
 *
 * Everything past this point runs on the service-role client, which bypasses
 * RLS. The returned userId is therefore load-bearing: every query in a
 * device-authenticated route must filter by it explicitly, because the database
 * will not do it here.
 */
export interface DeviceIdentity {
  deviceId: string;
  userId: string;
}

export async function authenticateDevice(
  request: NextRequest
): Promise<DeviceIdentity | null> {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;

  const token = header.slice("Bearer ".length).trim();
  if (!token) return null;

  const admin = createAdminClient();
  const { data } = await admin
    .from("devices")
    .select("id, user_id, users!inner(access_status)")
    .eq("token_hash", hashToken(token))
    .maybeSingle();

  if (!data) return null;

  // Checked here rather than only in the UI. The extension never sees a page,
  // so a gate that lives in a layout does not exist as far as ingest is
  // concerned, and ingest is the expensive path.
  const owner = data.users as unknown;
  const status = Array.isArray(owner)
    ? (owner[0] as { access_status?: string } | undefined)?.access_status
    : (owner as { access_status?: string } | null)?.access_status;
  if (status !== "approved") return null;

  // Fire and forget: a failed heartbeat should never fail the request it
  // belongs to. Powers "last seen" in the dashboard and stale-device cleanup.
  void admin
    .from("devices")
    .update({ last_seen_at: new Date().toISOString() })
    .eq("id", data.id)
    .then(() => undefined);

  return { deviceId: data.id, userId: data.user_id };
}

/**
 * Meter an authenticated device, or hand back the 429 to return.
 *
 * Exists because the 429 block is nine lines that were copied into three routes
 * and forgotten in five, and the one it was forgotten in was the most expensive
 * call in the product. Writing it once means adding a route is a single line
 * rather than a paragraph somebody skips.
 *
 * Returns `null` when the request may proceed, so a caller reads:
 *
 *   const limited = enforceDeviceLimit(identity, "artifactWrite");
 *   if (limited) return limited;
 *
 * Keyed by device rather than account throughout. The credential that can run a
 * loop is the one sitting on somebody's machine, and metering per account would
 * let a second browser double the ceiling.
 */
export function enforceDeviceLimit(
  identity: DeviceIdentity,
  which: keyof typeof LIMITS
): NextResponse | null {
  const { limit, windowMs } = LIMITS[which];
  const gate = rateLimit(`${which}:${identity.deviceId}`, limit, windowMs);
  if (gate.allowed) return null;

  return NextResponse.json(
    { error: "rate_limited", retryAfterSeconds: gate.retryAfterSeconds },
    { status: 429, headers: { ...DEVICE_CORS, "Retry-After": String(gate.retryAfterSeconds) } }
  );
}

/**
 * The extension has no stable origin, so these routes are open by CORS and
 * closed by token.
 *
 * Every custom header the extension sends must be listed here or the browser
 * rejects the request at preflight, before it ever reaches us. That failure
 * surfaces as a generic "Failed to fetch" on the client and produces no server
 * log at all, which makes it look like the remote host is broken.
 */
export const DEVICE_CORS = {
  "Access-Control-Allow-Origin": "*",
  // DELETE is here for device revocation on sign out. Omitting a method the
  // extension actually calls fails in preflight, which surfaces as a bare
  // "Failed to fetch" with no server log at all: the same shape as the missing
  // X-Syla-Artifact-Id header that cost a full debugging cycle.
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Syla-Artifact-Id",
  // Without this Chrome preflights every single upload, doubling the request
  // count on a sync that may run to hundreds of files.
  "Access-Control-Max-Age": "86400",
};
