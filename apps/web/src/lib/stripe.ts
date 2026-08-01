import "server-only";
import Stripe from "stripe";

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
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PRICE_ID);
}

/**
 * Map a Stripe subscription status onto ours.
 *
 * Stripe's vocabulary is larger than the product needs, and collapsing it here
 * rather than at each call site is what stops "unpaid" being handled in one
 * route and forgotten in another.
 */
export type SubscriptionStatus =
  | "none"
  | "trialing"
  | "active"
  | "past_due"
  | "canceled"
  | "incomplete";

export function toStatus(s: Stripe.Subscription.Status): SubscriptionStatus {
  switch (s) {
    case "active":
      return "active";
    case "trialing":
      return "trialing";
    case "past_due":
      return "past_due";
    case "canceled":
      return "canceled";
    case "unpaid":
      // Stripe has stopped retrying. Treat it as canceled for entitlement,
      // because continuing to serve Pro to an account that has given up paying
      // is a cost we carry indefinitely.
      return "canceled";
    default:
      return "incomplete";
  }
}

/**
 * Whether a status entitles Pro.
 *
 * `past_due` deliberately still counts. A card that failed on Tuesday is
 * usually a card that expired, not a student who left, and cutting off their
 * coursework mid-week over a retry that will succeed is the wrong trade.
 * Stripe moves the subscription to canceled or unpaid once it gives up, and
 * that is when access ends.
 */
export function entitlesPro(status: SubscriptionStatus): boolean {
  return status === "active" || status === "trialing" || status === "past_due";
}
