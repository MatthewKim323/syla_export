import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import Stripe from "stripe";

const required = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "STRIPE_SECRET_KEY",
  "STRIPE_3_MONTH_PRICE_ID",
  "STRIPE_WEBHOOK_SECRET",
] as const;

for (const name of required) {
  if (!process.env[name]) throw new Error(`${name} is required`);
}

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
);
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
const baseUrl = process.env.BILLING_TEST_BASE_URL ?? "http://localhost:3000";
const nonce = randomUUID().replaceAll("-", "");
const customerId = `cus_syla_test_${nonce}`;
const subscriptionId = `sub_syla_test_${nonce}`;
const eventIds: string[] = [];
let userId: string | undefined;

function subscription(status: "active" | "canceled") {
  return {
    id: subscriptionId,
    object: "subscription",
    customer: customerId,
    status,
    metadata: { sylaUserId: userId },
    cancel_at_period_end: status === "canceled",
    items: {
      object: "list",
      data: [
        {
          id: `si_${nonce}`,
          object: "subscription_item",
          current_period_end: Math.floor(Date.now() / 1000) + 90 * 24 * 60 * 60,
          price: {
            id: process.env.STRIPE_3_MONTH_PRICE_ID,
            object: "price",
            currency: "usd",
            unit_amount: 1999,
            recurring: { interval: "month", interval_count: 3 },
          },
        },
      ],
      has_more: false,
      url: `/v1/subscription_items?subscription=${subscriptionId}`,
    },
  };
}

async function deliver(type: string, object: unknown, eventId: string, createdEpoch?: number) {
  eventIds.push(eventId);
  const payload = JSON.stringify({
    id: eventId,
    object: "event",
    api_version: null,
    created: createdEpoch ?? Math.floor(Date.now() / 1000),
    data: { object },
    livemode: false,
    pending_webhooks: 1,
    request: null,
    type,
  });
  const signature = stripe.webhooks.generateTestHeaderString({
    payload,
    secret: process.env.STRIPE_WEBHOOK_SECRET!,
  });
  const response = await fetch(`${baseUrl}/api/billing/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": signature },
    body: payload,
  });
  const body = (await response.json()) as Record<string, unknown>;
  if (!response.ok) throw new Error(`${type} returned ${response.status}: ${JSON.stringify(body)}`);
  return body;
}

async function verifyInvalidSignature() {
  const payload = JSON.stringify({
    id: `evt_syla_invalid_${nonce}`,
    object: "event",
    created: Math.floor(Date.now() / 1000),
    data: { object: subscription("active") },
    livemode: false,
    type: "customer.subscription.created",
  });
  const signature = stripe.webhooks.generateTestHeaderString({
    payload,
    secret: `whsec_wrong_${nonce}`,
  });
  const response = await fetch(`${baseUrl}/api/billing/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": signature },
    body: payload,
  });
  if (response.status !== 400) {
    throw new Error(`invalid signature returned ${response.status}, expected 400`);
  }
}

async function account() {
  const { data, error } = await admin
    .from("users")
    .select(
      "tier, subscription_status, billing_customer_id, billing_subscription_id, billing_price_id, billing_interval_months, subscription_cancel_at_period_end"
    )
    .eq("id", userId!)
    .single();
  if (error) throw error;
  return data;
}

try {
  const { data, error } = await admin
    .from("users")
    .insert({ email: `billing-webhook-${nonce}@example.invalid` })
    .select("id")
    .single();
  if (error) throw error;
  userId = data.id;

  await verifyInvalidSignature();

  const createdId = `evt_syla_created_${nonce}`;
  const first = await deliver("customer.subscription.created", subscription("active"), createdId);
  if (first.received !== true) throw new Error("creation webhook was not acknowledged");

  const active = await account();
  if (
    active.tier !== "pro" ||
    active.subscription_status !== "active" ||
    active.billing_customer_id !== customerId ||
    active.billing_subscription_id !== subscriptionId ||
    active.billing_price_id !== process.env.STRIPE_3_MONTH_PRICE_ID ||
    active.billing_interval_months !== 3 ||
    active.subscription_cancel_at_period_end !== false
  ) {
    throw new Error(`active subscription was stored incorrectly: ${JSON.stringify(active)}`);
  }

  const replay = await deliver("customer.subscription.created", subscription("active"), createdId);
  if (replay.replay !== true) throw new Error("duplicate event was not detected as a replay");

  await deliver(
    "customer.subscription.deleted",
    subscription("canceled"),
    `evt_syla_deleted_${nonce}`
  );
  const canceled = await account();
  if (
    canceled.tier !== "free" ||
    canceled.subscription_status !== "canceled" ||
    canceled.subscription_cancel_at_period_end !== true
  ) {
    throw new Error(`canceled subscription was stored incorrectly: ${JSON.stringify(canceled)}`);
  }

  console.log("ok   signed subscription lifecycle");
  console.log("ok   invalid signatures are rejected");
  console.log("ok   webhook replay protection");
  console.log("ok   cancellation removes Pro entitlement");

  /*
   * Out-of-order delivery. Stripe guarantees at-least-once, not in-order: an
   * old "active" update can land after the cancellation it predates, and
   * before the ordering guard it won: the account read as Pro on the strength
   * of a stale event. Requires migration 0038; probed rather than assumed so
   * this suite still passes usefully on a database that predates it.
   */
  const { error: columnProbe } = await admin
    .from("users")
    .select("billing_state_as_of")
    .eq("id", userId!)
    .maybeSingle();
  if (columnProbe) {
    console.log("SKIP out-of-order delivery (migration 0038 not applied here)");
  } else {
    const stale = await deliver(
      "customer.subscription.updated",
      subscription("active"),
      `evt_syla_stale_${nonce}`,
      Math.floor(Date.now() / 1000) - 600
    );
    if (stale.received !== true) throw new Error("stale event was not acknowledged");
    const afterStale = await account();
    if (afterStale.tier !== "free" || afterStale.subscription_status !== "canceled") {
      throw new Error(
        `a stale event moved state backwards: ${JSON.stringify(afterStale)}`
      );
    }
    console.log("ok   a late old event cannot resurrect a canceled subscription");
  }
} finally {
  if (eventIds.length > 0) await admin.from("billing_events").delete().in("id", eventIds);
  if (userId) await admin.from("users").delete().eq("id", userId);
}
