# BILLING

Syla Pro has three auto-renewing subscription cadences:

| Plan | Exact Stripe price | Renewal |
|---|---:|---|
| Monthly | $7.99 USD | Every month |
| 3 months | $19.99 USD | Every 3 months |
| 4 months | $24.99 USD | Every 4 months |

Prices are defined once in `packages/core/src/plans.ts`. The browser submits a
plan key, never a Stripe price id or amount. The server maps that key to an
environment-specific price id.

## Entitlement

Stripe is canonical for subscription lifecycle. Signed webhook events snapshot
the current state onto `users` so ingestion and generation gates can perform a
fast one-row entitlement lookup.

- Checkout never grants Pro.
- `active`, `trialing`, and `past_due` retain Pro access.
- `incomplete`, `canceled`, `unpaid`, and expired subscriptions do not.
- Cancellation at period end retains access through the paid period.
- `billing_events` records processed Stripe event ids for idempotency and
  support visibility.
- Card changes, invoices, plan changes, and cancellation live in Stripe's
  customer portal.
- The application passes `STRIPE_PORTAL_CONFIGURATION_ID` explicitly so test
  and live mode cannot silently use different portal settings.

Academic quarter or semester selection remains part of the school profile. It
does not control which billing cadence a student may choose.

## Webhook events

Configure:

```text
checkout.session.completed
customer.subscription.created
customer.subscription.updated
customer.subscription.deleted
invoice.paid
invoice.payment_failed
```

Endpoint:

```text
https://usesyla.app/api/billing/webhook
```

The portal configuration must allow payment method updates, invoice history,
price changes between the three Syla Pro cadences, and cancellation at the end
of the current paid period. Its privacy and terms links point to the public Syla
policies.
