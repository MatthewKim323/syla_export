import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { fail } from "@/lib/errors";
import { report } from "@/lib/observe";
import { entitlesPro, planForPriceId, stripe, toStatus } from "@/lib/stripe";
import { recordStep } from "@/lib/funnel";

export const runtime = "nodejs";

/**
 * Apply a subscription snapshot, refusing to move state backwards in time.
 *
 * Stripe delivers at least once and in no particular order: a cancellation
 * and the older active update it superseded can arrive reversed, and writing
 * whichever lands last leaves an account active on the strength of a stale
 * event. `asOfEpoch` is the Stripe-clock moment the snapshot describes —
 * event.created for subscription events, the retrieval moment for objects
 * fetched fresh — and the update predicate only matches rows whose recorded
 * moment is not newer. A stale event matches nothing, is recognised as stale
 * rather than as a missing account, and returns without writing.
 */
async function applySubscription(
  subscription: Stripe.Subscription,
  asOfEpoch: number
): Promise<string> {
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
    billing_state_as_of: new Date(asOfEpoch * 1000).toISOString(),
  };

  const asOf = patch.billing_state_as_of;
  const query = admin
    .from("users")
    .update(patch)
    // Equal is allowed: redelivery of the same event is already absorbed by
    // the billing_events claim, and two distinct events in the same second
    // order arbitrarily either way.
    .or(`billing_state_as_of.is.null,billing_state_as_of.lte.${asOf}`);
  let { data, error } = sylaUserId
    ? await query.eq("id", sylaUserId).select("id")
    : await query.eq("billing_customer_id", customerId).select("id");

  /*
   * Deploy-order tolerance: until migration 0038 adds the column, the guarded
   * update fails with undefined_column, and a webhook that 500s on every
   * delivery until someone runs SQL is a worse failure than the ordering race
   * this guard closes. Fall back to the unguarded write, say so once per
   * event, and the guard arms itself the moment the column exists.
   */
  if (error && /billing_state_as_of/.test(error.message)) {
    report(
      new Error("billing_state_as_of missing; apply migration 0038 to arm the ordering guard"),
      { code: "billing_ordering_column_missing" },
      "warning"
    );
    const { billing_state_as_of: _dropped, ...legacyPatch } = patch;
    void _dropped;
    const legacy = admin.from("users").update(legacyPatch);
    ({ data, error } = sylaUserId
      ? await legacy.eq("id", sylaUserId).select("id")
      : await legacy.eq("billing_customer_id", customerId).select("id"));
  }
  if (error) throw new Error(`could not apply subscription: ${error.message}`);
  const userId = data?.[0]?.id as string | undefined;
  if (!userId) {
    // Nothing matched: either the account does not exist, which Stripe should
    // retry, or it holds newer state than this event describes, which Stripe
    // must not retry. The probe tells them apart.
    const probe = sylaUserId
      ? admin.from("users").select("id").eq("id", sylaUserId)
      : admin.from("users").select("id").eq("billing_customer_id", customerId);
    const { data: existing } = await probe.maybeSingle();
    if (existing?.id) {
      report(
        new Error(`stale billing event skipped for subscription ${subscription.id}`),
        { code: "billing_event_stale", extra: { asOf } },
        "warning"
      );
      return existing.id as string;
    }
    throw new Error(
      `no account matched subscription ${subscription.id} for customer ${customerId}`
    );
  }
  return userId;
}

async function applyInvoice(invoice: Stripe.Invoice, asOfEpoch: number): Promise<string | null> {
  const reference = invoice.parent?.subscription_details?.subscription;
  if (!reference) return null;
  // A freshly retrieved subscription describes now, not the event's moment.
  const subscription =
    typeof reference === "string" ? await stripe().subscriptions.retrieve(reference) : reference;
  const asOf = typeof reference === "string" ? Math.floor(Date.now() / 1000) : asOfEpoch;
  return applySubscription(subscription, asOf);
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
        userId = await applySubscription(event.data.object as Stripe.Subscription, event.created);
        break;
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        const reference = session.subscription;
        if (reference) {
          const subscription =
            typeof reference === "string"
              ? await stripe().subscriptions.retrieve(reference)
              : reference;
          // Retrieved fresh: the snapshot describes now, not the event moment.
          const asOf =
            typeof reference === "string" ? Math.floor(Date.now() / 1000) : event.created;
          userId = await applySubscription(subscription, asOf);
        }
        break;
      }
      case "invoice.paid":
      case "invoice.payment_failed":
        userId = await applyInvoice(event.data.object as Stripe.Invoice, event.created);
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
