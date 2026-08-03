-- Plus exists in code and not in the database.
--
-- packages/core/src/plans.ts defines three tiers, gives Plus its own limits
-- (fused notes, 30-minute sync, 200 notes a month), and exports
-- PLUS_PRICE_CENTS. The enum backing users.tier has only ever held two values,
-- so writing 'plus' to a row fails at the database rather than anywhere a test
-- would have caught it.
--
-- Nothing has hit this because nothing sells Plus yet. It would have been found
-- by the first person who bought it, which is the worst available moment.
--
-- Additive and idempotent: an enum value cannot be removed, and adding one
-- cannot invalidate an existing row.
alter type subscription_tier add value if not exists 'plus';

comment on column users.tier is
  'Entitlement, and the source of truth for it. What each tier means lives in packages/core/src/plans.ts, deliberately in code so pricing experiments do not need a migration.';
