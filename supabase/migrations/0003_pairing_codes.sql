-- Short-lived codes that let the extension prove it belongs to a signed-in user.
--
-- The extension never sees a Supabase session. The student reads a code off the
-- web app and types it into the popup, which trades it for a long-lived device
-- token. That keeps the auth session in exactly one place (the browser tab) and
-- gives us a revocable credential per device.

create table pairing_codes (
  code        text primary key,
  user_id     uuid not null references users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  consumed_at timestamptz
);

create index on pairing_codes (user_id, created_at desc);

alter table pairing_codes enable row level security;

create policy "own rows" on pairing_codes
  for all using (
    user_id = (select id from users where auth_user_id = auth.uid())
  );
