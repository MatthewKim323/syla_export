import "server-only";
import Stripe from "stripe";
import {
  SUBSCRIPTION_PLANS,
  type BillingPlan,
  type SubscriptionPlan,
} from "@syla/core";

/**
 * Stripe client and the tier mapping.
 *
 * Kept separate from the routes so the rule that decides entitlement lives in
 * one place. Checkout, the webhook, and the portal all read from here.
 */

/** Lazily constructed: importing this file must not require the key to exist. */
let client: Stripe | null = null;

export function stripe(): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new Error("STRIPE_SECRET_KEY is not set");
  }
  client ??= new Stripe(process.env.STRIPE_SECRET_KEY);
  return client;
}

export function billingConfigured(): boolean {
  return Boolean(
    process.env.STRIPE_SECRET_KEY &&
      process.env.STRIPE_MONTHLY_PRICE_ID &&
      process.env.STRIPE_3_MONTH_PRICE_ID &&
      process.env.STRIPE_4_MONTH_PRICE_ID
  );
}

export function portalConfigurationId(): string {
  const id = process.env.STRIPE_PORTAL_CONFIGURATION_ID;
  if (!id) throw new Error("STRIPE_PORTAL_CONFIGURATION_ID is not set");
  return id;
}

const PRICE_ENV: Record<BillingPlan, string> = {
  monthly: "STRIPE_MONTHLY_PRICE_ID",
  three_month: "STRIPE_3_MONTH_PRICE_ID",
  four_month: "STRIPE_4_MONTH_PRICE_ID",
};

export function priceIdFor(plan: BillingPlan): string {
  const id = process.env[PRICE_ENV[plan]];
  if (!id) throw new Error(`Stripe ${plan} price is not configured`);
  return id;
}

export function planForPriceId(priceId: string): SubscriptionPlan | null {
  for (const plan of Object.values(SUBSCRIPTION_PLANS)) {
    if (process.env[PRICE_ENV[plan.id]] === priceId) return plan;
  }
  return null;
}

export type StoredSubscriptionStatus =
  | "none"
  | "trialing"
  | "active"
  | "past_due"
  | "canceled"
  | "incomplete";

export function toStatus(status: Stripe.Subscription.Status): StoredSubscriptionStatus {
  if (status === "trialing") return "trialing";
  if (status === "active") return "active";
  if (status === "past_due") return "past_due";
  if (status === "incomplete") return "incomplete";
  return "canceled";
}

/** Keep access during Stripe's payment-retry window, then remove it on cancellation. */
export function entitlesPro(status: StoredSubscriptionStatus): boolean {
  return status === "trialing" || status === "active" || status === "past_due";
}
