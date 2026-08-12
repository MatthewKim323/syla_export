-- Let strangers in.
--
-- Signup was invite-only, enforced in the database by `enforce_user_allowlist`
-- so that no application bug could route around it. That was right while Syla
-- had five users and one of them wrote it. It is fatal for a public launch: a
-- student who watches a video, lands, and signs up is told "Invite-only right
-- now", which is a marketing funnel with a conversion rate of exactly zero.
--
-- Opening it is only safe because the spend ceilings landed first. A free
-- account is bounded at $0.50 of inference a month, the whole service at $50 a
-- day, and every expensive route is rate limited on a counter shared across
-- instances. The damage one stranger can do is a known, small number rather
-- than an argument.
--
-- **A row, not an environment variable.** An env var means a redeploy, and the
-- moment this switch is wanted is the moment a redeploy is the last thing
-- anybody wants to wait for: a bot signup flood at 2am, or a cost spike during
-- a launch. One UPDATE takes effect on the next signup with nothing to build
-- and nothing to promote.

create table service_settings (
  -- Exactly one row, forever. The check constraint plus a primary key on a
  -- constant is the standard way to say "singleton" in Postgres, and it means
  -- no query anywhere has to guess which settings row is the real one.
  id           boolean primary key default true check (id),

  -- Whether anybody may create a working account.
  --
  -- False keeps the historical behaviour exactly: only `allowed_emails` gets
  -- in. Starts false on purpose, so applying this migration changes nothing
  -- until somebody deliberately opens the door.
  signups_open boolean not null default false,

  updated_at   timestamptz not null default now()
);

insert into service_settings (id, signups_open) values (true, false);

alter table service_settings enable row level security;
-- No policy. Operator state, service role only. A student being able to read
-- whether signups are open is harmless; a student being able to write it is
-- not, and there is no reason to offer the first without the second.

-- ---------------------------------------------------------------------------
-- admission
-- ---------------------------------------------------------------------------

-- Admission, with the door optionally open.
--
-- Three rules, in strict order of authority:
--
--   1. an explicit `denied` is an operator banning somebody, and outranks
--      everything. Without this, opening signups would silently un-ban every
--      account that had ever been removed, which is the sort of thing nobody
--      discovers until the person they banned turns up again.
--   2. the allowlist still admits, so invites keep working while closed.
--   3. open signups admit everybody else.
create or replace function enforce_user_allowlist()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_allowed boolean;
  v_open    boolean;
begin
  -- A ban is deliberate and wins, open or closed.
  if new.access_status = 'denied' then
    new.approved_at := null;
    return new;
  end if;

  select exists (
    select 1
    from allowed_emails ae
    where lower(ae.email) = lower(new.email)
  ) into v_allowed;

  select signups_open into v_open from service_settings where id;

  if v_allowed or coalesce(v_open, false) then
    new.access_status := 'approved';
    new.approved_at := coalesce(new.approved_at, now());
  else
    new.access_status := 'pending';
    new.approved_at := null;
  end if;

  return new;
end;
$$;

-- Trigger definition unchanged; only the body above moved.

-- ---------------------------------------------------------------------------
-- reading it
-- ---------------------------------------------------------------------------

-- Whether signups are open, for the sign-in screen.
--
-- A function rather than a select, because the login page is rendered for
-- people with no session at all and `service_settings` is deliberately
-- unreadable by `anon`. This exposes exactly one boolean and nothing else.
create or replace function signups_are_open()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select signups_open from service_settings where id), false);
$$;

revoke all on function signups_are_open() from public;
grant execute on function signups_are_open() to anon, authenticated, service_role;
