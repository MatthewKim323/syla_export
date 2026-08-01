-- Bridge Supabase auth to our own users table.
--
-- Everything in the schema hangs off public.users.id rather than auth.uid()
-- directly, so that a Syla user is not permanently welded to one auth provider
-- row. This trigger keeps the two in sync at signup.

create or replace function handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.users (auth_user_id, email)
  values (new.id, new.email)
  on conflict (auth_user_id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_auth_user();

-- Backfill anyone who signed up before this migration existed.
insert into public.users (auth_user_id, email)
select id, email from auth.users
on conflict (auth_user_id) do nothing;
