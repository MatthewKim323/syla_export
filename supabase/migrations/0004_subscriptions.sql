-- Subscription tier on the account.
--
-- Tier lives on users so every gate (how many courses sync, how often, how many
-- assistants can connect) resolves from one row. Limits themselves live in code
-- (packages/core/src/plans.ts) rather than the database, because we will tune
-- them far more often than we will migrate.

create type subscription_tier as enum ('free', 'pro');

-- Mirrors the provider's lifecycle. 'none' means never subscribed, which is
-- different from 'canceled' and drives different copy in the UI.
create type subscription_status as enum (
  'none', 'trialing', 'active', 'past_due', 'canceled', 'incomplete'
);

alter table users
  add column tier                 subscription_tier   not null default 'free',
  add column subscription_status  subscription_status not null default 'none',
  add column tier_updated_at      timestamptz,
  add column billing_customer_id  text,
  add column current_period_end   timestamptz;

create index on users (billing_customer_id);

-- Authorization grants issued to the extension carry the tier at issue time
-- only as a convenience; every enforcement point re-reads users.tier, so a
-- downgrade takes effect immediately rather than at the next pairing.
comment on column users.tier is
  'Source of truth for entitlement. Always re-read at enforcement time, never cached in a token.';
