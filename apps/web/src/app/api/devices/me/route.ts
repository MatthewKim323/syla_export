import { NextResponse, type NextRequest } from "next/server";
import { limitsFor, type Tier } from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { authenticateDevice, DEVICE_CORS } from "@/lib/device-auth";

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

  const [{ data: user }, { count: courseCount }] = await Promise.all([
    admin
      .from("users")
      .select("email, tier, subscription_status")
      .eq("id", identity.userId)
      .single(),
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
    return NextResponse.json(
      { error: "could_not_revoke", detail: error.message },
      { status: 500, headers: DEVICE_CORS }
    );
  }
  return NextResponse.json({ revoked: true }, { headers: DEVICE_CORS });
}
