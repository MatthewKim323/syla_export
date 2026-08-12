-- Credentials a script can hold.
--
-- Syla has three ways to authenticate and none of them work for the thing a
-- technical student actually wants to do, which is run something on a schedule
-- from a machine with no browser:
--
--   OAuth 2.1 + PKCE   a redirect flow. There is no browser in a cron job.
--   device tokens      minted by pairing, and only the extension is meant to hold one.
--   the legacy MCP URL deprecated, and a secret in a path leaks into every log.
--
-- So: personal access tokens. The pattern GitHub and Stripe use, and the reason
-- anybody can build against them in an afternoon.
--
-- **Only the hash is stored.** Same rule as every other credential here: a
-- database dump must not be enough to read somebody's coursework. The value is
-- shown once at creation and is genuinely unrecoverable afterwards, which is
-- worth saying out loud in the UI rather than discovering.

create table agent_tokens (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,

  -- What the student called it. The whole point of naming a token is being able
  -- to revoke the right one in six months, when "my script" and "the other one"
  -- are indistinguishable.
  name         text not null,

  token_hash   text not null unique,

  -- Space-separated, per RFC 6749, and validated in application code against
  -- packages/core/src/scopes.ts rather than by a check constraint here. Scopes
  -- get added; a constraint would turn every addition into a migration.
  scopes       text not null default 'academic:read',

  created_at   timestamptz not null default now(),
  last_used_at timestamptz,

  -- Expiry is required, not optional.
  --
  -- A credential that lives forever is one nobody ever gets around to rotating,
  -- and this one sits in a student's dotfiles next to their other secrets. The
  -- application picks the default; the column simply refuses to be null so that
  -- "no expiry" is never quietly the answer.
  expires_at   timestamptz not null,

  -- Kept rather than deleted on revocation, so the activity log still has
  -- something to name. A revoked token that vanishes turns its own audit trail
  -- into rows attributed to nothing.
  revoked_at   timestamptz
);

-- The lookup on every single request: by hash, live only.
create index agent_tokens_lookup on agent_tokens (token_hash) where revoked_at is null;
-- The dashboard's list.
create index agent_tokens_owner on agent_tokens (user_id, created_at desc);

alter table agent_tokens enable row level security;

-- Readable by the student who owns it, and never writable from a session.
--
-- Creation and revocation both go through routes on the service role, because
-- minting a credential is not something a browser should be able to do by
-- writing a row: the token value has to be generated server-side, hashed
-- server-side, and returned exactly once.
create policy "own tokens" on agent_tokens
  for select using (
    user_id = (select id from users where auth_user_id = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- the activity log learns about agents
-- ---------------------------------------------------------------------------

-- `assistant_activity` records what each connection read, keyed by OAuth client.
-- An agent token is not an OAuth client, so without this every agent's activity
-- collapses into "An assistant" and a student auditing their account cannot
-- tell their own script from ChatGPT.
alter table assistant_activity
  add column agent_token_id uuid references agent_tokens(id) on delete set null;

create index assistant_activity_agent
  on assistant_activity (agent_token_id, occurred_at desc)
  where agent_token_id is not null;
