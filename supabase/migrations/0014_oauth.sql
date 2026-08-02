-- OAuth 2.1 for the MCP server.
--
-- Replaces the per-user secret in the URL path. That worked and was revocable,
-- but a URL leaks in ways a header does not: browser history, screenshots,
-- shared chat transcripts, proxy logs. It also grants everything to whoever
-- holds it, with no per-client revocation and no expiry.
--
-- Everything here stores hashes, never the credential. A database dump must not
-- be enough to impersonate a student's assistant.

-- Dynamically registered clients (RFC 7591). Claude and ChatGPT register
-- themselves on first connect rather than us pre-provisioning either.
create table oauth_clients (
  id                          uuid primary key default gen_random_uuid(),
  client_id                   text not null unique,
  -- Null for public clients, which is what MCP clients using PKCE are.
  client_secret_hash          text,
  client_name                 text,
  redirect_uris               text[] not null,
  grant_types                 text[] not null default '{authorization_code,refresh_token}',
  token_endpoint_auth_method  text not null default 'none',
  created_at                  timestamptz not null default now()
);

-- Authorization codes. Single use, short lived, bound to one PKCE challenge and
-- one redirect_uri.
create table oauth_auth_codes (
  id                    uuid primary key default gen_random_uuid(),
  code_hash             text not null unique,
  client_id             text not null references oauth_clients(client_id) on delete cascade,
  user_id               uuid not null references users(id) on delete cascade,
  redirect_uri          text not null,
  -- OAuth 2.1 requires PKCE. S256 only: 'plain' is still in the spec and is
  -- worth nothing against an attacker who can see the request.
  code_challenge        text not null,
  code_challenge_method text not null default 'S256',
  scope                 text not null default 'read',
  expires_at            timestamptz not null,
  used_at               timestamptz,
  created_at            timestamptz not null default now()
);

create table oauth_tokens (
  id            uuid primary key default gen_random_uuid(),
  token_hash    text not null unique,
  kind          text not null check (kind in ('access', 'refresh')),
  client_id     text not null references oauth_clients(client_id) on delete cascade,
  user_id       uuid not null references users(id) on delete cascade,
  scope         text not null default 'read',
  -- Refresh tokens rotate: the replacement points back at what it replaced, so
  -- a replayed old token can be detected and the whole chain revoked.
  parent_id     uuid references oauth_tokens(id) on delete set null,
  expires_at    timestamptz,
  revoked_at    timestamptz,
  last_used_at  timestamptz,
  created_at    timestamptz not null default now()
);

create index on oauth_tokens (user_id, kind);
create index on oauth_tokens (client_id);
create index on oauth_auth_codes (expires_at);

-- These tables are only ever touched by the service role from route handlers
-- that authenticate the caller themselves. RLS is enabled with no policy so a
-- leaked anon key reads nothing, matching every other table here.
alter table oauth_clients     enable row level security;
alter table oauth_auth_codes  enable row level security;
alter table oauth_tokens      enable row level security;

comment on table oauth_tokens is
  'Access and refresh tokens, stored as sha256 hashes. Revoking a row is what ends an assistant''s access.';
