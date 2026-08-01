import { NextResponse } from "next/server";
import { limitsFor, type Tier } from "@syla/core";
import { createClient } from "@/lib/supabase/server";

/** Account, entitlement, and usage. Drives the dashboard and the authorize screen. */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const { data: row } = await supabase
    .from("users")
    .select("id, email, tier, subscription_status, current_period_end")
    .eq("auth_user_id", user.id)
    .single();

  if (!row) {
    return NextResponse.json({ error: "user_not_provisioned" }, { status: 500 });
  }

  const [{ count: courseCount }, { count: deviceCount }] = await Promise.all([
    supabase.from("courses").select("id", { count: "exact", head: true }),
    supabase.from("devices").select("id", { count: "exact", head: true }),
  ]);

  const tier = row.tier as Tier;

  return NextResponse.json({
    email: row.email,
    tier,
    subscriptionStatus: row.subscription_status,
    currentPeriodEnd: row.current_period_end,
    limits: limitsFor(tier),
    usage: {
      courses: courseCount ?? 0,
      devices: deviceCount ?? 0,
    },
  });
}
