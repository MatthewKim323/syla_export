# BILLING

Pro is **$8/month**, set in `packages/core/src/plans.ts` as `PRO_PRICE_CENTS`.
The checkout session, the upgrade card, and any pricing page all read from
there, so the number a student sees and the number Stripe charges cannot drift
apart.

## Why $8

Measured, not guessed. Ingest costs about **$0.34 per two-course corpus**, paid
the moment someone signs up whether or not they ever convert. Fixed
infrastructure is about **$45/month**. At a 2% conversion rate:

| price | break-even | signups needed per semester |
|---|---|---|
| $5 | covers ingest, barely | ~880 |
| $8 | real margin per conversion | ~410 |

$8 leaves room for the reranker and embeddings to grow with usage. Free-tier
users do not get contextual retrieval precisely because giving it to everyone
moves break-even from $2.45 to $6.62.

## Setup

1. **Create the product** at dashboard.stripe.com → Products.
   - Recurring, **$8.00 USD monthly**.
   - Copy the **price** id (`price_...`), not the product id.

2. **Set the environment variables** in Vercel and in `.env.local`:

```bash
vercel env add STRIPE_SECRET_KEY production      # sk_live_... (sk_test_... first)
vercel env add STRIPE_PRICE_ID production        # price_...
vercel env add STRIPE_WEBHOOK_SECRET production  # whsec_..., from step 3
```

Until all three are set, `billingConfigured()` is false, the API returns 503,
and the upgrade button says billing is not switched on. Nothing breaks.

3. **Add the webhook** at dashboard.stripe.com → Developers → Webhooks:

   - URL: `https://syla-nine.vercel.app/api/billing/webhook`
   - Events: `customer.subscription.created`, `customer.subscription.updated`,
     `customer.subscription.deleted`, `checkout.session.completed`

   Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.

4. **Enable the billing portal** at Settings → Billing → Customer portal, with
   cancellation and payment-method updates on. `/api/billing/portal` sends
   students there rather than rebuilding cancellation, which is the flow most
   worth not getting subtly wrong.

## How entitlement is decided

**The webhook is the only thing that grants Pro.** The checkout success
redirect grants nothing: it is a URL the student's browser visits, so anyone
who can type it could claim to have paid. `success_url` only sets `upgraded=1`
for the copy.

Entitlement is derived from the subscription's own `status` on every event,
never inferred from the event type. Stripe delivers events out of order and
more than once, so "subscription.updated means active" is wrong often enough to
matter. Reading status off the object is order-independent and idempotent for
free.

| Stripe status | tier | why |
|---|---|---|
| `active`, `trialing` | pro | |
| `past_due` | **pro** | a card that failed on Tuesday is usually a card that expired, not a student who left. Stripe retries; access ends when it gives up. The UI says payment failed. |
| `unpaid` | free | Stripe has stopped retrying |
| `canceled`, `incomplete` | free | |

An event whose customer matches no account returns **500 on purpose**, so
Stripe keeps retrying. A paying customer matched to nobody is a support case,
and a 200 would make Stripe stop telling us.

## Verified

`customer.subscription.*` events are exercised against the running server with
real Stripe signatures, on a synthetic account:

- unsigned, wrong-secret, and tampered bodies are all rejected with 400, and
  none of them changes a tier
- an active subscription grants Pro and records the period end
- replaying the same event is idempotent
- `past_due` keeps Pro and records the status
- `unpaid` and `canceled` remove it
- an unmatched customer returns 500

## Manual overrides

For the founders beta, flipping someone to Pro by hand is still fine:

```sql
update users set tier = 'pro', tier_updated_at = now() where email = '...';
```

A manual tier is overwritten the next time a webhook arrives for that account.
That only happens if they also have a Stripe subscription, so hand-granted
accounts stay hand-granted.
