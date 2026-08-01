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
