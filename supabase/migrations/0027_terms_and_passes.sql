-- School-aware academic terms and one-time term-pass entitlements.
--
-- The original semesters table was never populated. Rename it while it is
-- still unused, then make Canvas term identity and dates durable instead of
-- reparsing a display string on every request.

create type academic_calendar_kind as enum ('quarter', 'semester');
create type term_pass_status as enum (
  'pending', 'active', 'refunded', 'disputed', 'expired', 'revoked'
);

alter table users
  add column academic_calendar academic_calendar_kind,
  add column academic_calendar_source text
    check (academic_calendar_source in ('institution_directory', 'canvas', 'student')),
  add column academic_calendar_confirmed_at timestamptz,
  add column institution_confirmed_at timestamptz;

alter table semesters rename to academic_terms;
alter table academic_terms rename column name to label;
alter table courses rename column semester_id to academic_term_id;

alter table academic_terms
  add column source text not null default 'canvas',
  add column source_term_id text,
  add column calendar academic_calendar_kind,
  add column status text not null default 'current'
    check (status in ('upcoming', 'current', 'archived')),
  add column confirmed_at timestamptz;

update academic_terms
set status = case when is_active then 'current' else 'archived' end;

alter table academic_terms drop column is_active;

create unique index academic_terms_source_identity
  on academic_terms (user_id, source, source_term_id)
  where source_term_id is not null;
create unique index academic_terms_one_current
  on academic_terms (user_id)
  where status = 'current';
create index academic_terms_user_dates
  on academic_terms (user_id, starts_on desc, ends_on desc);

-- Preserve every existing course immediately. Dates and Canvas term ids fill
-- in on the next sync, but navigation and current-term scoping work on deploy.
insert into academic_terms (user_id, label, source, calendar, status)
select distinct c.user_id, c.term, 'canvas', u.academic_calendar, 'archived'
from courses c
join users u on u.id = c.user_id
where c.term is not null
  and not exists (
    select 1 from academic_terms t
    where t.user_id = c.user_id and t.source = 'canvas' and t.label = c.term
  );

with ranked as (
  select
    id,
    row_number() over (
      partition by user_id
      order by
        coalesce((regexp_match(label, '(20[0-9]{2})'))[1]::integer, 0) desc,
        case
          when lower(label) like '%fall%' or lower(label) like '%autumn%' then 4
          when lower(label) like '%summer%' then 3
          when lower(label) like '%spring%' then 2
          when lower(label) like '%winter%' then 1
          else 0
        end desc
    ) as position
  from academic_terms
)
update academic_terms t
set status = 'current'
from ranked r
where t.id = r.id and r.position = 1;

update courses c
set academic_term_id = t.id
from academic_terms t
where c.academic_term_id is null
  and c.user_id = t.user_id
  and c.term = t.label;

create table term_passes (
  id                         uuid primary key default gen_random_uuid(),
  user_id                    uuid not null references users(id) on delete cascade,
  academic_term_id           uuid references academic_terms(id) on delete set null,
  calendar                   academic_calendar_kind not null,
  term_label                 text not null,
  status                     term_pass_status not null default 'pending',
  access_starts_at           timestamptz not null,
  access_ends_at             timestamptz not null,
  stripe_customer_id         text not null,
  stripe_checkout_session_id text not null unique,
  stripe_payment_intent_id   text unique,
  stripe_price_id            text not null,
  amount_paid_cents          integer not null check (amount_paid_cents >= 0),
  currency                   text not null default 'usd',
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  check (access_ends_at > access_starts_at)
);

create index term_passes_user_access
  on term_passes (user_id, access_ends_at desc);
create index term_passes_active
  on term_passes (user_id, access_ends_at)
  where status = 'active';

create table billing_events (
  id              text primary key,
  event_type      text not null,
  user_id         uuid references users(id) on delete set null,
  processed_at    timestamptz not null default now()
);

create index billing_events_user_time on billing_events (user_id, processed_at desc);

alter table term_passes enable row level security;
alter table billing_events enable row level security;

create policy "own rows" on term_passes
  for select using (
    user_id in (select id from users where auth_user_id = auth.uid())
  );

create policy "own rows" on billing_events
  for select using (
    user_id in (select id from users where auth_user_id = auth.uid())
  );

comment on column users.academic_calendar is
  'Confirmed school calendar. Profile is canonical; a Stripe price never changes it.';
comment on table academic_terms is
  'Durable academic periods from Canvas, with student confirmation when source dates are incomplete.';
comment on table term_passes is
  'Canonical one-time paid entitlement ledger. Signed Stripe webhooks are the only activation path.';
comment on table billing_events is
  'Processed Stripe event ids for replay visibility and billing support.';
