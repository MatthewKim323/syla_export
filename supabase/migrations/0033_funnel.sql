-- Who arrived, where from, and how far they got.
--
-- Nothing measured anything. The plan is to pay creators to send students here,
-- and the question that decides whether to pay a second one is "did the first
-- one produce subscribers", which no data anywhere could answer. Views are not
-- an answer; a creator with 48,000 views and no activations is a creator you
-- stop paying.
--
-- **First-party, in Postgres, deliberately.** The obvious move is a third-party
-- SDK, and it is the wrong one here. The privacy policy promises that nobody
-- reads a student's course material, and every processor added is a category of
-- recipient that has to be disclosed under both Chrome's user-data rules and
-- OpenAI's plugin rules. Syla already runs a database. Sending a student's
-- academic life to an analytics vendor to learn which TikTok worked is a bad
-- trade of trust for convenience.
--
-- Nothing here records what anyone asked or what any document contains. The
-- events are milestones, not behaviour: reached this step, at this time, having
-- arrived from there.

-- ---------------------------------------------------------------------------
-- attribution, remembered once
-- ---------------------------------------------------------------------------

-- First touch, kept on the account forever.
--
-- On the account rather than only in the event stream because the question is
-- asked months later, against a subscription, and joining back through a cookie
-- that expired is not an answer. First touch rather than last: the creator who
-- introduced somebody to Syla earned that signup, and the retargeting ad they
-- happened to click on the way to checkout did not.
alter table users
  add column attribution jsonb,
  add column attributed_at timestamptz;

comment on column users.attribution is
  'First-touch acquisition: {ref, utm_source, utm_medium, utm_campaign, landing_path}. Never overwritten.';

-- ---------------------------------------------------------------------------
-- the funnel
-- ---------------------------------------------------------------------------

create table funnel_events (
  id           bigserial primary key,

  -- The anonymous visitor, from a first-party cookie set on first landing.
  -- This is what bridges "somebody watched a video" to "somebody paid": the
  -- events before an account exists and the events after it are the same
  -- person, and without this they are two unrelated rows.
  visitor_id   text not null,

  -- Filled in from the moment there is an account, and backfilled onto that
  -- visitor's earlier rows at signup, so a funnel query does not have to
  -- understand that a person used to be anonymous.
  user_id      uuid references users(id) on delete set null,

  -- One of the milestones in packages/core/src/funnel.ts. Text rather than an
  -- enum: adding a step to a funnel should not require a migration, and an
  -- unknown value degrades to an uncounted row rather than a failed insert.
  event        text not null,

  -- Carried on every row as well as on the account, so the pre-signup half of
  -- the funnel can be grouped by creator too. Otherwise the only measurable
  -- conversion is signup-to-paid, and the expensive drop-off is earlier.
  ref          text,
  utm_source   text,
  utm_medium   text,
  utm_campaign text,

  -- Milestone context only: a course count, a plan id, a step name. Never a
  -- query, never a filename, never anything from a document.
  props        jsonb,

  occurred_at  timestamptz not null default now()
);

-- The three questions this table exists to answer, in the order it is asked:
-- how did one visitor progress, how did one creator's cohort convert, and what
-- happened yesterday.
create index funnel_events_visitor on funnel_events (visitor_id, occurred_at);
create index funnel_events_user    on funnel_events (user_id, occurred_at) where user_id is not null;
create index funnel_events_ref     on funnel_events (ref, event, occurred_at) where ref is not null;
create index funnel_events_recent  on funnel_events (occurred_at desc);

-- One row per visitor per milestone. A landing page that re-renders, a student
-- who opens the dashboard eleven times, a retried request: none of those are
-- progress, and counting them would inflate exactly the numbers used to decide
-- where to spend money.
create unique index funnel_events_once
  on funnel_events (visitor_id, event);

alter table funnel_events enable row level security;
-- No policy. Only the service role writes, and only an operator reads, through
-- /ops. A student has no business reading the funnel and no reason to want to.

-- ---------------------------------------------------------------------------
-- rollup
-- ---------------------------------------------------------------------------

-- What each creator actually produced.
--
-- A view rather than a materialised table: the volumes here are tiny next to
-- `chunks`, and a stale number that decides a marketing spend is worse than a
-- slow one. Grouped by `ref` because that is the unit a decision is made about.
create or replace view creator_funnel as
select
  coalesce(f.ref, '(direct)')                                           as ref,
  count(distinct f.visitor_id)                                          as visitors,
  count(distinct f.visitor_id) filter (where f.event = 'signup_completed')   as signups,
  count(distinct f.visitor_id) filter (where f.event = 'course_synced')      as synced,
  count(distinct f.visitor_id) filter (where f.event = 'assistant_connected') as connected,
  count(distinct f.visitor_id) filter (where f.event = 'activated')          as activated,
  count(distinct f.visitor_id) filter (where f.event = 'subscription_created') as subscribed,
  min(f.occurred_at)                                                    as first_seen,
  max(f.occurred_at)                                                    as last_seen
from funnel_events f
group by coalesce(f.ref, '(direct)');

revoke all on creator_funnel from public, anon, authenticated;
grant select on creator_funnel to service_role;
