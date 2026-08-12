import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { billingConfigured, priceIdFor, stripe } from "@/lib/stripe";
import { canonicalOrigin } from "@/lib/origin";
import { recordStep } from "@/lib/funnel";

const CheckoutRequest = z.object({
  plan: z.enum(["monthly", "three_month", "four_month"]),
});

const CHECKOUT_ALLOWED_STATUSES = new Set(["none", "canceled"]);

/** Start one of the three server-priced Syla Pro subscriptions. */
export async function POST(request: NextRequest) {
  if (!billingConfigured()) {
    return NextResponse.json({ error: "billing_not_configured" }, { status: 503 });
  }

  const parsed = CheckoutRequest.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_plan" }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const admin = createAdminClient();
  const { data: row } = await admin
    .from("users")
    .select("id, email, subscription_status, billing_customer_id, billing_subscription_id")
    .eq("auth_user_id", user.id)
    .single();
  if (!row) return NextResponse.json({ error: "user_not_provisioned" }, { status: 500 });
  if (
    row.billing_subscription_id &&
    !CHECKOUT_ALLOWED_STATUSES.has(row.subscription_status as string)
  ) {
    return NextResponse.json({ error: "already_subscribed" }, { status: 409 });
  }

  const s = stripe();
  let customerId = row.billing_customer_id as string | null;
  if (!customerId) {
    const customer = await s.customers.create({
      email: row.email as string,
      metadata: { sylaUserId: row.id as string },
    });
    customerId = customer.id;
    const { error } = await admin
      .from("users")
      .update({ billing_customer_id: customerId })
      .eq("id", row.id);
    if (error) return NextResponse.json({ error: "customer_link_failed" }, { status: 500 });
  }

  const plan = parsed.data.plan;
  // Stripe sends the student back here after paying. Canonical, so a checkout
  // begun on a deployment hostname still returns them to the product.
  const origin = canonicalOrigin(request);
  const metadata = { sylaUserId: row.id as string, plan };

  try {
    const session = await s.checkout.sessions.create(
      {
        mode: "subscription",
        customer: customerId,
        line_items: [{ price: priceIdFor(plan), quantity: 1 }],
        metadata,
        subscription_data: { metadata },
        success_url: `${origin}/settings/plan?checkout=complete`,
        cancel_url: `${origin}/settings/plan?checkout=canceled`,
        allow_promotion_codes: true,
      },
      {
        idempotencyKey: `checkout:${row.id}:${plan}:${Math.floor(Date.now() / 600_000)}`,
      }
    );
    void recordStep("checkout_started", { userId: row.id as string, props: { plan } });
    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("[billing] checkout failed", error);
    return NextResponse.json({ error: "checkout_failed" }, { status: 502 });
  }
}
