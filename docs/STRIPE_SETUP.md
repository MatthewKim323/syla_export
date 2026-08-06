# STRIPE SETUP

## Catalog

Create one product named `Syla Pro` with tax code `txcd_10103000`, Software as
a service for personal use. Add three recurring USD prices:

| Nickname | Amount | Recurring interval |
|---|---:|---|
| Monthly | $7.99 | 1 month |
| 3-Month | $19.99 | 3 months |
| 4-Month | $24.99 | 4 months |

Create the same catalog separately in Stripe sandbox and live mode. Price ids
are mode-specific.

## Environment

```text
STRIPE_SECRET_KEY=sk_test_...
STRIPE_MONTHLY_PRICE_ID=price_...
STRIPE_3_MONTH_PRICE_ID=price_...
STRIPE_4_MONTH_PRICE_ID=price_...
STRIPE_WEBHOOK_SECRET=whsec_...
```

Use sandbox values locally and during payment testing. Use permanent live
credentials in Vercel production. Stripe CLI login keys expire and must not be
used as permanent production credentials.

## Webhook

Create a sandbox endpoint and a live endpoint at:

```text
https://usesyla.app/api/billing/webhook
```

Subscribe both to:

```text
checkout.session.completed
customer.subscription.created
customer.subscription.updated
customer.subscription.deleted
invoice.paid
invoice.payment_failed
```

Each mode and endpoint has its own `whsec_...` signing secret.

## Sandbox checklist

1. Verify Checkout displays $7.99 and a monthly renewal.
2. Verify Checkout displays $19.99 and a 3-month renewal.
3. Verify Checkout displays $24.99 and a 4-month renewal.
4. Complete a payment with a Stripe test card.
5. Confirm the signed webhook sets `users.tier = 'pro'`.
6. Replay the same event and confirm it is acknowledged once.
7. Schedule cancellation and confirm access remains until period end.
8. Cancel immediately and confirm entitlement returns to Free.
9. Send an invalid signature and confirm the webhook returns 400.

Switch Vercel to live keys only after this checklist passes.
