# STRIPE SETUP

The code is written and tested. Until three environment variables exist the
billing API returns 503 and the upgrade button says billing is not switched on,
so nothing is broken while this sits undone.

Roughly fifteen minutes. Do it in test mode first; the switch to live is two
values.

---

## 1. The product

**dashboard.stripe.com → Product catalogue → Add product**

- Name: `Syla Pro`
- Description: `Every class, state-of-the-art retrieval, 5 connected assistants`
- Pricing: **Recurring**, **$8.00 USD**, **Monthly**

Save, then open the product and copy the **price ID**. It starts `price_`.

> Copy the price, not the product. A `prod_` id in `STRIPE_PRICE_ID` fails at
> checkout with an error that names neither the field nor the reason.

## 2. The API key

**Developers → API keys → Secret key → Reveal**

Test mode starts `sk_test_`. That is the one to use now.

## 3. The webhook

**Developers → Webhooks → Add endpoint**

- Endpoint URL: `https://syla-nine.vercel.app/api/billing/webhook`
- Events, exactly these four:
  - `checkout.session.completed`
  - `customer.subscription.created`
  - `customer.subscription.updated`
  - `customer.subscription.deleted`

Add it, then reveal the **signing secret**. It starts `whsec_`.

This is the piece that grants Pro. The success redirect grants nothing on
purpose: it is a URL a browser visits, so anyone who can type it could claim to
have paid.

## 4. The customer portal

**Settings → Billing → Customer portal**

Turn on **Cancel subscriptions** and **Update payment methods**, then save.

`/api/billing/portal` sends students here rather than rebuilding cancellation,
which is the flow most worth not getting subtly wrong.

## 5. The variables

```bash
cd apps/web
vercel env add STRIPE_SECRET_KEY production        # sk_test_... for now
vercel env add STRIPE_PRICE_ID production          # price_...
vercel env add STRIPE_WEBHOOK_SECRET production    # whsec_...
```

Then redeploy from the repo root, not from `apps/web`:

```bash
cd /Users/matthewkim/dev/syla
vercel deploy --prod --yes
```

> Deploying from `apps/web` creates a second Vercel project called `web`. It
> already happened once.

Put the same three in `apps/web/.env.local` for local testing.

## 6. Check it

Syla → Connections → Plan → **Upgrade**. Card `4242 4242 4242 4242`, any future
expiry, any CVC.

You should land back on Connections, and the plan should read **Pro**. Confirm
it actually flipped rather than merely appearing to:

```sql
select email, tier, subscription_status, current_period_end from users;
```

Then **Manage billing → Cancel**, and check the tier returns to `free`.

If the tier does not change, the webhook is the thing to look at:
**Developers → Webhooks → your endpoint → Attempts**. A 400 means the signing
secret is wrong. A 500 with `no account matched subscription` means the Stripe
customer is not linked to a Syla user, which happens if a subscription was
created by hand in the dashboard rather than through checkout.

## 7. Going live

Toggle the dashboard out of test mode, recreate the product and the webhook
there, and replace `STRIPE_SECRET_KEY` with `sk_live_` and
`STRIPE_WEBHOOK_SECRET` with the live endpoint's secret. Test and live objects
are entirely separate: a test `price_` id does not exist in live mode.

## What the code already handles

- `past_due` **keeps** Pro. A card that failed on Tuesday is usually a card that
  expired, not a student who left. Access ends at `unpaid` or `canceled`, when
  Stripe has given up. The UI says payment failed meanwhile.
- Events are applied from the subscription's own status, never inferred from the
  event type, so out-of-order and duplicate deliveries are harmless.
- An event whose customer matches no account returns 500 so Stripe retries,
  because a paying customer matched to nobody is a support case.
- One Stripe customer per student, stored on the user row, so nobody ends up
  holding three subscriptions.

## Manual grants

For the founders beta, this stays valid and costs nothing:

```sql
update users set tier = 'pro', tier_updated_at = now() where email = '...';
```

A hand-set tier is only overwritten if that account later has a real Stripe
subscription, so granted accounts stay granted.
