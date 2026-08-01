import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { billingConfigured, stripe } from "@/lib/stripe";

/**
 * Start a Stripe Checkout session for Pro.
 *
 * The customer is created once and stored on the user row. Creating a new one
 * per checkout is the standard way to end up with a student holding three
 * subscriptions and no way to see it, because each customer has its own
 * billing history and the portal only shows one.
 */
export async function POST(request: NextRequest) {
  if (!billingConfigured()) {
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
    .select("id, email, tier, billing_customer_id")
    .eq("auth_user_id", user.id)
    .single();
  if (!row) return NextResponse.json({ error: "user_not_provisioned" }, { status: 500 });

  // Already paying. Sending them to checkout again would charge twice.
  if (row.tier === "pro") {
    return NextResponse.json({ error: "already_pro" }, { status: 409 });
  }

  const s = stripe();

  let customerId = row.billing_customer_id as string | null;
  if (!customerId) {
    const customer = await s.customers.create({
      email: row.email as string,
      // The webhook arrives with no session and cannot query by auth id, so the
      // application user id has to travel with the customer.
      metadata: { sylaUserId: row.id as string },
    });
    customerId = customer.id;
    await admin.from("users").update({ billing_customer_id: customerId }).eq("id", row.id);
  }

  const origin = request.headers.get("origin") ?? new URL(request.url).origin;

  const session = await s.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    line_items: [{ price: process.env.STRIPE_PRICE_ID!, quantity: 1 }],
    // Repeated on the subscription too. Webhook events for a subscription do
    // not carry the checkout session's metadata, so putting it only on the
    // session leaves the webhook unable to identify the user.
    subscription_data: { metadata: { sylaUserId: row.id as string } },
    success_url: `${origin}/connections?upgraded=1`,
    cancel_url: `${origin}/connections`,
    allow_promotion_codes: true,
  });

  return NextResponse.json({ url: session.url });
}
