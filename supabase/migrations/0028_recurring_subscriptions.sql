-- Recurring Syla Pro subscriptions.
--
-- Stripe is canonical for billing lifecycle. These columns are the signed
-- webhook snapshot used by fast entitlement checks and account UI.

alter table users
  add column billing_subscription_id text,
  add column billing_price_id text,
  add column billing_interval_months smallint
    check (billing_interval_months in (1, 3, 4)),
  add column subscription_cancel_at_period_end boolean not null default false;

create unique index users_billing_subscription_id
  on users (billing_subscription_id)
  where billing_subscription_id is not null;

comment on column users.billing_subscription_id is
  'Current Stripe subscription id, updated only from signed Stripe events.';
comment on column users.billing_price_id is
  'Current Stripe price id for the active subscription.';
comment on column users.billing_interval_months is
  'Recurring billing cadence in months: 1, 3, or 4.';
comment on column users.subscription_cancel_at_period_end is
  'True when Stripe will cancel the subscription at the end of its current paid period.';
comment on table term_passes is
  'Legacy empty table from the abandoned one-time pass model. No longer used for entitlement.';
