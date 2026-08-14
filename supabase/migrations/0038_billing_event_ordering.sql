-- 0038: subscription state must not move backwards in time.
--
-- Stripe delivers webhooks at least once and in no particular order. A
-- cancellation and the older "active" update it superseded can arrive
-- reversed, and applySubscription wrote whichever landed last: an account
-- reads as active because a stale event was delivered late. The daily
-- reconciliation job repaired this within 24 hours, which bounded the damage
-- and also meant nobody would ever see it happen.
--
-- The guard needs to know which Stripe moment the current state describes.
-- `event.created` is Stripe's own clock for that; this column records it at
-- apply time, and the webhook refuses to apply state older than what is
-- already recorded. Null means "state predates this migration", which every
-- event beats, so existing accounts converge on the first delivery.

alter table users add column if not exists billing_state_as_of timestamptz;

comment on column users.billing_state_as_of is
  'Stripe event.created of the last applied billing event. The webhook refuses to move state backwards past this moment.';
