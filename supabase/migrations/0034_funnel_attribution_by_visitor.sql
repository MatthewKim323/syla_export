-- Attribution belongs to the person, not to the row.
--
-- `creator_funnel` grouped by `funnel_events.ref`, which is only ever set on
-- events that happened while the referral was still in hand: the landing view,
-- the sign-in click. Everything after signup is recorded from a device token, a
-- Stripe webhook, or an MCP call, none of which has ever seen a query string.
--
-- So a creator's row showed visitors and then zeroes. Signups, activations and
-- subscriptions all fell into `(direct)`, and the one number the whole system
-- exists to produce -- did this creator make us money -- was structurally
-- guaranteed to read zero however well they performed.
--
-- Caught by an integration test before any of it was believed, which is the
-- argument for testing a metric rather than eyeballing a dashboard: nothing
-- errored, nothing looked broken, and every number was wrong.
--
-- Two things had to change, and the second is the one that is easy to miss.
--
-- **Attribution is resolved once per person**, from their earliest attributed
-- event, rather than read off each row. Someone arrives from somewhere once and
-- everything they do afterwards belongs to that somewhere. Threading the ref
-- through every call site instead would be a rule somebody has to remember in
-- eleven places and will not remember in the twelfth.
--
-- **The person is not the visitor.** A browser cookie identifies somebody until
-- they have an account; after that, events arrive from an extension or a
-- webhook with no cookie at all, and `recordStep` files them under a synthetic
-- `user:<id>` visitor. Those are the same human and two different visitor ids.
-- `claimVisitor` backfills `user_id` onto the anonymous rows at signup, so
-- `coalesce(user_id::text, visitor_id)` is the one key that spans both halves:
-- the account where there is one, the cookie where there is not.

create or replace view creator_funnel as
with events as (
  select
    -- The person. An account id once one exists, a cookie before that, and the
    -- backfill at signup is what makes the two halves join.
    coalesce(user_id::text, visitor_id) as person,
    event,
    ref,
    occurred_at
  from funnel_events
),
person_ref as (
  -- First touch, per person. Matches `users.attribution`, deliberately: two
  -- definitions of first touch that disagree would be worse than none.
  select distinct on (person)
    person,
    ref
  from events
  where ref is not null
  order by person, occurred_at asc
),
attributed as (
  select
    e.person,
    e.event,
    e.occurred_at,
    coalesce(p.ref, '(direct)') as ref
  from events e
  left join person_ref p on p.person = e.person
)
select
  a.ref,
  count(distinct a.person) filter (where a.event = 'landing_view')         as visitors,
  count(distinct a.person) filter (where a.event = 'signup_completed')     as signups,
  count(distinct a.person) filter (where a.event = 'course_synced')        as synced,
  count(distinct a.person) filter (where a.event = 'assistant_connected')  as connected,
  count(distinct a.person) filter (where a.event = 'activated')            as activated,
  count(distinct a.person) filter (where a.event = 'subscription_created') as subscribed,
  min(a.occurred_at)                                                      as first_seen,
  max(a.occurred_at)                                                      as last_seen
from attributed a
group by a.ref;

revoke all on creator_funnel from public, anon, authenticated;
grant select on creator_funnel to service_role;
