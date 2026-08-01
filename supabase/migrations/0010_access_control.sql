-- Waitlist and invite-only access.
--
-- Signup is open at the auth layer (anyone with a Google account can
-- authenticate) but access to the product is not. Authentication and
-- authorization are separated deliberately: a stranger can prove who they are
-- and still hold no entitlement, which is what makes a private beta private
-- without maintaining a second identity system.
--
-- This matters beyond exclusivity. Every account that reaches the product can
-- spend money: embeddings, storage, and model calls. An ungated signup page
-- next to an API key is an unbounded liability.

create type access_status as enum ('pending', 'approved', 'denied');

alter table users
  add column access_status access_status not null default 'pending',
  add column approved_at   timestamptz,
  add column invited_by    text;

-- Existing accounts predate the gate and keep their access.
update users set access_status = 'approved', approved_at = now();

create index on users (access_status);

-- ---------------------------------------------------------------------------
-- allowlist
-- ---------------------------------------------------------------------------

-- Emails cleared to enter, independent of whether they have signed up yet.
-- Adding a row here is the whole admission action; the trigger below applies it
-- the moment that person authenticates, so invitations work before first login.
create table allowed_emails (
  email      text primary key,
  note       text,
  added_at   timestamptz not null default now()
);

alter table allowed_emails enable row level security;
-- No policy: only the service role reaches this table. Admission is an
-- operator action, never a user-facing one.

-- ---------------------------------------------------------------------------
-- waitlist
-- ---------------------------------------------------------------------------

create table waitlist (
  id           uuid primary key default gen_random_uuid(),
  email        text not null unique,
  school       text,
  referral     text,
  -- Free text about what they actually want. The most useful column here:
  -- it is the only place early users describe the problem in their own words.
  note         text,
  created_at   timestamptz not null default now(),
  invited_at   timestamptz
);

create index on waitlist (created_at desc);
create index on waitlist (invited_at) where invited_at is null;

alter table waitlist enable row level security;
-- Inserts arrive through a server route on the service role, so no policy is
-- granted to anon. Signing up for a waitlist should never require an account,
-- and the public should never be able to read who else has signed up.

-- ---------------------------------------------------------------------------
-- admission
-- ---------------------------------------------------------------------------

-- Applied at signup so an invited person is approved the first time they log
-- in, with no manual step between the invitation and their first session.
create or replace function handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_allowed boolean;
begin
  select exists(select 1 from allowed_emails ae where lower(ae.email) = lower(new.email))
    into v_allowed;

  insert into public.users (auth_user_id, email, access_status, approved_at)
  values (
    new.id,
    new.email,
    case when v_allowed then 'approved'::access_status else 'pending'::access_status end,
    case when v_allowed then now() else null end
  )
  on conflict (auth_user_id) do nothing;

  -- Close the loop on the waitlist row, so an invited person is not still
  -- sitting in the "not yet invited" queue after they have joined.
  update waitlist set invited_at = coalesce(invited_at, now())
   where lower(email) = lower(new.email);

  return new;
end;
$$;
