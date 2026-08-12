import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { fail } from "@/lib/errors";
import { report } from "@/lib/observe";
import { entitlesPro, planForPriceId, stripe, toStatus } from "@/lib/stripe";
import { recordStep } from "@/lib/funnel";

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

  /*
   * Claim the event before handling it, not after.
   *
   * This counted `billing_events`, then processed, then inserted. Two
   * deliveries of the same event arriving together both passed the count, both
   * ran the handler, and the loser's insert hit a unique violation that was
   * swallowed. Stripe retries on any non-2xx and delivers at least once, so
   * concurrent duplicates are a normal Tuesday rather than a thought
   * experiment.
   *
   * It happened to be harmless: `applySubscription` writes a fixed patch, so
   * running it twice lands the same rows. That is luck, not design, and it
   * stops being true the first time a handler here does anything incremental,
   * sends an email, or issues a refund. The insert is the lock, so exactly one
   * delivery can win it.
   *
   * A duplicate returns 200. Telling Stripe an event failed because it already
   * succeeded would earn a retry of work that is already done.
   */
  const { error: claimError } = await admin
    .from("billing_events")
    .insert({ id: event.id, event_type: event.type });

  if (claimError) {
    // 23505 is unique_violation: another delivery of this exact event id got
    // here first. Anything else is a real database problem and Stripe should
    // retry, because we have not handled the event and have not recorded it.
    if (claimError.code === "23505") {
      return NextResponse.json({ received: true, replay: true });
    }
    return fail("billing_claim_failed", 500, claimError, { extra: { eventType: event.type } });
  }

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

    // The row already exists; this only attaches which account it resolved to,
    // which is what makes the table useful for answering "what happened to this
    // student's subscription" later.
    if (userId) {
      await admin.from("billing_events").update({ user_id: userId }).eq("id", event.id);

      // The end of the funnel. Recorded from the webhook rather than the
      // checkout redirect, because a student who closes the tab on Stripe's
      // success page has still paid, and one who reaches that page after a
      // failed card has not.
      if (event.type === "customer.subscription.created" || event.type === "checkout.session.completed") {
        void recordStep("subscription_created", { userId, props: { eventType: event.type } });
      }
    }
  } catch (error) {
    /*
     * Release the claim, or the retry can never succeed.
     *
     * Claiming before handling is what makes this exactly-once, and it creates
     * exactly one new way to be wrong: a handler that throws has already
     * written the row that says "handled". Stripe retries, the retry hits the
     * unique violation, returns 200, and the event is silently dropped forever
     * having never been applied. That is a worse failure than the race this
     * replaced, because it is permanent and completely invisible.
     *
     * So the claim is released on the way out and the 500 stands, which puts
     * the event back into Stripe's retry schedule where it belongs.
     */
    await admin
      .from("billing_events")
      .delete()
      .eq("id", event.id)
      .then(
        () => undefined,
        (e) => report(e, { code: "billing_claim_release_failed", extra: { eventId: event.id } })
      );

    return fail("billing_webhook_failed", 500, error, { extra: { eventType: event.type } });
  }

  return NextResponse.json({ received: true });
}
