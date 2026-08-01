import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { entitlesPro, stripe, toStatus } from "@/lib/stripe";

/**
 * Stripe webhook. The only thing that grants or removes Pro.
 *
 * Deliberately not driven by the checkout success redirect. That redirect is a
 * URL the student's browser visits, so anyone who can type it can claim to
 * have paid. The webhook is signed by Stripe and is the only trustworthy
 * signal, which is why success_url only says "upgraded=1" for the copy and
 * grants nothing.
 *
 * Entitlement is derived from the subscription's own status on every event
 * rather than inferred from the event type. Stripe delivers events out of
 * order and more than once, so "subscription.updated means active" is wrong
 * often enough to matter; reading status off the object is order-independent
 * and naturally idempotent.
 */

// The signature is computed over the exact bytes Stripe sent. Any parsing or
// re-serialising before verification breaks it.
export const runtime = "nodejs";

async function applySubscription(subscription: Stripe.Subscription) {
  const admin = createAdminClient();

  const status = toStatus(subscription.status);
  const tier = entitlesPro(status) ? "pro" : "free";

  // The user id travels on the subscription's metadata, set at checkout. The
  // customer id is the fallback for a subscription created any other way, such
  // as by hand in the Stripe dashboard.
  const sylaUserId = subscription.metadata?.sylaUserId;
  const customerId =
    typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;

  const periodEnd = (subscription as unknown as { current_period_end?: number })
    .current_period_end;

  const patch = {
    tier,
    subscription_status: status,
    tier_updated_at: new Date().toISOString(),
    billing_customer_id: customerId,
    current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
  };

  const query = admin.from("users").update(patch);
  const { data, error } = sylaUserId
    ? await query.eq("id", sylaUserId).select("id")
    : await query.eq("billing_customer_id", customerId).select("id");

  if (error) throw new Error(`could not apply subscription: ${error.message}`);
  if (!data?.length) {
    // Loud rather than silent: a paying customer matched to no account is a
    // support case, and returning 200 here would let Stripe stop retrying.
    throw new Error(
      `no account matched subscription ${subscription.id} (customer ${customerId}, metadata ${sylaUserId ?? "none"})`
    );
  }
}

export async function POST(request: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "webhook_not_configured" }, { status: 503 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "missing_signature" }, { status: 400 });
  }

  const raw = await request.text();

  let event: Stripe.Event;
  try {
    event = await stripe().webhooks.constructEventAsync(raw, signature, secret);
  } catch (e) {
    // An unverified body is not a Stripe event. 400 so Stripe does not retry
    // something that will never verify.
    return NextResponse.json({ error: `invalid_signature: ${(e as Error).message}` }, { status: 400 });
  }

  try {
    switch (event.type) {
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        await applySubscription(event.data.object as Stripe.Subscription);
        break;

      case "checkout.session.completed": {
        // The subscription object is what carries status, so fetch it rather
        // than assuming a completed checkout means an active subscription. It
        // does not when the payment method requires further action.
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.subscription) {
          const id =
            typeof session.subscription === "string"
              ? session.subscription
              : session.subscription.id;
          await applySubscription(await stripe().subscriptions.retrieve(id));
        }
        break;
      }

      default:
        // Everything else is acknowledged and ignored. Returning an error for
        // unhandled types makes Stripe retry events we will never act on.
        break;
    }
  } catch (e) {
    // 500 so Stripe retries. Swallowing this would leave a student who paid
    // sitting on the free tier with no record of why.
    console.error("[billing] webhook failed", event.type, e);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
