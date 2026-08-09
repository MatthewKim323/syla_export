import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { billingConfigured, portalConfigurationId, stripe } from "@/lib/stripe";
import { canonicalOrigin } from "@/lib/origin";

/**
 * Send the student to Stripe's billing portal.
 *
 * Cancelling, updating a card, and downloading invoices all live there.
 * Rebuilding any of that is work with no upside, and getting cancellation
 * subtly wrong is how a subscription outlives the person who cancelled it.
 */
export async function POST(request: NextRequest) {
  if (!billingConfigured() || !process.env.STRIPE_PORTAL_CONFIGURATION_ID) {
    return NextResponse.json({ error: "billing_not_configured" }, { status: 503 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const admin = createAdminClient();
  const { data: row } = await admin
    .from("users")
    .select("billing_customer_id")
    .eq("auth_user_id", user.id)
    .single();

  const customerId = row?.billing_customer_id as string | null;
  if (!customerId) {
    // No Stripe customer means they never started a subscription. A portal
    // session cannot be created, and the honest answer is that there is
    // nothing to manage.
    return NextResponse.json({ error: "no_subscription" }, { status: 404 });
  }

  try {
    const session = await stripe().billingPortal.sessions.create({
      customer: customerId,
      configuration: portalConfigurationId(),
      return_url: `${canonicalOrigin(request)}/settings/plan`,
    });
    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("[billing] portal failed", error);
    return NextResponse.json({ error: "portal_failed" }, { status: 502 });
  }
}
