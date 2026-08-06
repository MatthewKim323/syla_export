import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { entitlesPro, planForPriceId, stripe, toStatus } from "@/lib/stripe";

export const runtime = "nodejs";

async function applySubscription(subscription: Stripe.Subscription): Promise<string> {
  const item = subscription.items.data[0];
  if (!item || subscription.items.data.length !== 1) {
    throw new Error(`subscription ${subscription.id} must contain exactly one price`);
  }

  const plan = planForPriceId(item.price.id);
  if (!plan) throw new Error(`subscription ${subscription.id} contains an unknown price`);
  if (
    item.price.currency !== "usd" ||
    item.price.unit_amount !== plan.priceCents ||
    item.price.recurring?.interval !== "month" ||
    item.price.recurring.interval_count !== plan.intervalMonths
  ) {
    throw new Error(`subscription ${subscription.id} price does not match ${plan.id}`);
  }

  const status = toStatus(subscription.status);
  const customerId =
    typeof subscription.customer === "string"
      ? subscription.customer
      : subscription.customer.id;
  const sylaUserId = subscription.metadata?.sylaUserId;
  const admin = createAdminClient();
  const patch = {
    tier: entitlesPro(status) ? "pro" : "free",
    subscription_status: status,
    tier_updated_at: new Date().toISOString(),
    billing_customer_id: customerId,
    billing_subscription_id: subscription.id,
    billing_price_id: item.price.id,
    billing_interval_months: plan.intervalMonths,
    subscription_cancel_at_period_end: subscription.cancel_at_period_end,
    current_period_end: item.current_period_end
      ? new Date(item.current_period_end * 1000).toISOString()
      : null,
  };

  const query = admin.from("users").update(patch);
  const { data, error } = sylaUserId
    ? await query.eq("id", sylaUserId).select("id")
    : await query.eq("billing_customer_id", customerId).select("id");
  if (error) throw new Error(`could not apply subscription: ${error.message}`);
  const userId = data?.[0]?.id as string | undefined;
  if (!userId) {
    throw new Error(
      `no account matched subscription ${subscription.id} for customer ${customerId}`
    );
  }
  return userId;
}

async function applyInvoice(invoice: Stripe.Invoice): Promise<string | null> {
  const reference = invoice.parent?.subscription_details?.subscription;
  if (!reference) return null;
  const subscription =
    typeof reference === "string" ? await stripe().subscriptions.retrieve(reference) : reference;
  return applySubscription(subscription);
}

export async function POST(request: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "webhook_not_configured" }, { status: 503 });
  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "missing_signature" }, { status: 400 });

  const raw = await request.text();
  let event: Stripe.Event;
  try {
    event = await stripe().webhooks.constructEventAsync(raw, signature, secret);
  } catch (error) {
    return NextResponse.json(
      { error: `invalid_signature: ${(error as Error).message}` },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { count } = await admin
    .from("billing_events")
    .select("id", { count: "exact", head: true })
    .eq("id", event.id);
  if ((count ?? 0) > 0) return NextResponse.json({ received: true, replay: true });

  let userId: string | null = null;
  try {
    switch (event.type) {
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        userId = await applySubscription(event.data.object as Stripe.Subscription);
        break;
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        const reference = session.subscription;
        if (reference) {
          const subscription =
            typeof reference === "string"
              ? await stripe().subscriptions.retrieve(reference)
              : reference;
          userId = await applySubscription(subscription);
        }
        break;
      }
      case "invoice.paid":
      case "invoice.payment_failed":
        userId = await applyInvoice(event.data.object as Stripe.Invoice);
        break;
      default:
        break;
    }

    const { error } = await admin.from("billing_events").insert({
      id: event.id,
      event_type: event.type,
      user_id: userId,
    });
    if (error && error.code !== "23505") throw error;
  } catch (error) {
    console.error("[billing] webhook failed", event.type, error);
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
