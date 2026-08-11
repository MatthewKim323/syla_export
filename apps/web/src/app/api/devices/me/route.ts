import { NextResponse, type NextRequest } from "next/server";
import { limitsFor, type Tier } from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { authenticateDevice, DEVICE_CORS, enforceDeviceLimit } from "@/lib/device-auth";
import { cleanSourcePrefs } from "@/lib/source-prefs";
import { fail } from "@/lib/errors";

/**
 * Account and entitlement for a signed-in extension.
 *
 * Tier is read live rather than baked into the device token, so an upgrade or
 * downgrade takes effect on the next popup open instead of the next pairing.
 */
export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: DEVICE_CORS });
}

export async function GET(request: NextRequest) {
  const identity = await authenticateDevice(request);
  if (!identity) {
    return NextResponse.json({ error: "invalid_device" }, { status: 401, headers: DEVICE_CORS });
  }

  const admin = createAdminClient();

  const [{ data: user }, { data: sourceRow }, { count: courseCount }] = await Promise.all([
    admin
      .from("users")
      .select("email, tier, subscription_status")
      .eq("id", identity.userId)
      .single(),
    // Separate so an app server deployed just before the migration still
    // returns account and entitlement data instead of treating the user as
    // missing. The source defaults to on until the column lands.
    admin.from("users").select("source_prefs").eq("id", identity.userId).maybeSingle(),
    admin
      .from("courses")
      .select("id", { count: "exact", head: true })
      .eq("user_id", identity.userId),
  ]);

  if (!user) {
    return NextResponse.json({ error: "user_not_found" }, { status: 404, headers: DEVICE_CORS });
  }

  const tier = user.tier as Tier;

  return NextResponse.json(
    {
      email: user.email,
      tier,
      subscriptionStatus: user.subscription_status,
      limits: limitsFor(tier),
      usage: { courses: courseCount ?? 0 },
      sources: cleanSourcePrefs(sourceRow?.source_prefs),
    },
    { headers: DEVICE_CORS }
  );
}

/**
 * Revoke this browser.
 *
 * Signing out in the extension used to call chrome.storage.local.remove and
 * stop there, which cleared the token from the popup and left its hash valid in
 * the database forever. A student who signed out on a shared or stolen laptop
 * was still connected, and the privacy policy promised the opposite.
 *
 * Deleting the row is the revocation: authenticateDevice resolves a token by
 * its hash, so once the row is gone the token authenticates nothing. No
 * revoked_at column, because a device that cannot be un-revoked has no state
 * worth keeping.
 *
 * Authenticated by the device token itself. A browser can always revoke
 * itself, and holding the token is exactly the authority being given up.
 */
/**
 * Record why this browser did or did not sync.
 *
 * Written by the service worker on every alarm whose reason changed. Small and
 * frequent-ish, so it is deliberately a separate verb from GET rather than
 * something bolted onto a heartbeat: the heartbeat says a browser is alive, and
 * this says whether the thing that makes Syla proactive is actually running on
 * it.
 */
export async function PATCH(request: NextRequest) {
  const identity = await authenticateDevice(request);
  if (!identity) {
    return NextResponse.json({ error: "invalid_device" }, { status: 401, headers: DEVICE_CORS });
  }

  // Written by an extension a student can modify, on an alarm we do not
  // control, so the write rate is not ours to assume.
  const limited = await enforceDeviceLimit(identity, "deviceState");
  if (limited) return limited;

  const body = await request.json().catch(() => ({}));
  const state = body.syncState;
  if (!state || typeof state !== "object") {
    return NextResponse.json({ error: "syncState required" }, { status: 400, headers: DEVICE_CORS });
  }

  // Only the fields we understand. This is written by an extension that a
  // student could modify, and it lands in a jsonb column an operator reads.
  const clean = {
    reason: String(state.reason ?? "").slice(0, 60),
    autoSync: state.autoSync === true,
    sourceEnabled: state.sourceEnabled !== false,
    hasPermission: state.hasPermission === true,
    hasCourses: state.hasCourses === true,
    nextSyncAt: typeof state.nextSyncAt === "number" ? state.nextSyncAt : null,
    at: new Date().toISOString(),
  };

  const admin = createAdminClient();
  await admin.from("devices").update({ sync_state: clean }).eq("id", identity.deviceId);

  return NextResponse.json({ ok: true }, { headers: DEVICE_CORS });
}

export async function DELETE(request: NextRequest) {
  const identity = await authenticateDevice(request);
  if (!identity) {
    return NextResponse.json({ error: "invalid_device" }, { status: 401, headers: DEVICE_CORS });
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("devices")
    .delete()
    .eq("id", identity.deviceId)
    .eq("user_id", identity.userId);

  if (error) {
    return fail("could_not_revoke", 500, error, {
      headers: DEVICE_CORS,
      userId: identity.userId,
    });
  }
  return NextResponse.json({ revoked: true }, { headers: DEVICE_CORS });
}
