-- Make allowed_emails authoritative for every access path.
--
-- The application already gates pages, API routes, device tokens, and MCP
-- grants on users.access_status. This migration closes the two database-level
-- gaps that remained:
--   1. removing an email from the allowlist did not revoke an existing user;
--   2. a Supabase session could still use user-scoped RLS policies directly.

create or replace function enforce_user_allowlist()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_allowed boolean;
begin
  select exists (
    select 1
    from allowed_emails ae
    where lower(ae.email) = lower(new.email)
  ) into v_allowed;

  if v_allowed then
    new.access_status := 'approved';
    new.approved_at := coalesce(new.approved_at, now());
  else
    new.access_status := 'pending';
    new.approved_at := null;
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_user_allowlist on users;
create trigger enforce_user_allowlist
before insert or update of email, access_status on users
for each row execute function enforce_user_allowlist();

create or replace function sync_allowed_email_accounts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    update users
    set access_status = 'pending', approved_at = null
    where lower(email) = lower(old.email);
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    update users
    set access_status = 'approved', approved_at = coalesce(approved_at, now())
    where lower(email) = lower(new.email);
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists sync_allowed_email_accounts on allowed_emails;
create trigger sync_allowed_email_accounts
after insert or update or delete on allowed_emails
for each row execute function sync_allowed_email_accounts();

-- Normalize existing rows before tightening RLS. An approved account without a
-- matching allowlist row is not admitted, regardless of how it got there.
update users set access_status = access_status;

-- RLS policies on child tables resolve ownership through users. Tightening the
-- users policy therefore closes every existing user-scoped table without a
-- fragile list of table names. SECURITY DEFINER is required because
-- allowed_emails intentionally has no client-readable policy.
create or replace function current_user_is_admitted()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from users u
    join allowed_emails ae on lower(ae.email) = lower(u.email)
    where u.auth_user_id = auth.uid()
      and u.access_status = 'approved'
  );
$$;

revoke all on function current_user_is_admitted() from public;
grant execute on function current_user_is_admitted() to authenticated;

drop policy if exists "own row" on users;
create policy "admitted own row" on users
  for all
  using (
    auth_user_id = auth.uid()
    and current_user_is_admitted()
  )
  with check (
    auth_user_id = auth.uid()
    and current_user_is_admitted()
  );
