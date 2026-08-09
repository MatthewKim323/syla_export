-- Syla initial schema.
--
-- Two storage strategies live side by side on purpose:
--   Structured rows  (assignments, announcements, events) answer questions about
--                    deadlines, grades, and status. These must never be answered
--                    from an embedding.
--   Semantic chunks  (chunks) answer conceptual questions about course material.
--
-- Every row that can be retrieved carries user_id AND course_id. Retrieval filters
-- on both, always. Cross-user leakage is the one bug that ends the company.

create extension if not exists "vector";
create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- identity
-- ---------------------------------------------------------------------------

create table users (
  id              uuid primary key default gen_random_uuid(),
  auth_user_id    uuid unique,                -- supabase auth.users.id
  email           text not null,
  institution     text,
  canvas_base_url text,                       -- e.g. https://canvas.school.edu
  created_at      timestamptz not null default now()
);

-- One row per browser that runs the Syla extension. The extension authenticates
-- with a bearer token; we only ever persist its hash.
create table devices (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  label       text,
  token_hash  text not null unique,
  user_agent  text,
  created_at  timestamptz not null default now(),
  last_seen_at timestamptz
);

-- Per-user secret used to build the remote MCP URL. Replaced by real OAuth 2.1
-- before any public launch; this is deliberate demo-stage scaffolding.
create table mcp_grants (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  platform     text not null,                 -- claude | chatgpt | other
  token_hash   text not null unique,
  scopes       text[] not null default '{read}',
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);

-- ---------------------------------------------------------------------------
-- academic structure
-- ---------------------------------------------------------------------------

create table semesters (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid not null references users(id) on delete cascade,
  name      text not null,                    -- "Fall 2026"
  starts_on date,
  ends_on   date,
  is_active boolean not null default true
);

create type brain_status as enum ('empty', 'syncing', 'ready', 'attention', 'error');

create table courses (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references users(id) on delete cascade,
  semester_id      uuid references semesters(id) on delete set null,
  canvas_course_id text,
  code             text,                      -- "ECON 101"
  name             text not null,
  professor        text,
  term             text,
  canvas_url       text,
  brain_status     brain_status not null default 'empty',
  last_synced_at   timestamptz,
  created_at       timestamptz not null default now(),
  unique (user_id, canvas_course_id)
);

create type artifact_kind as enum (
  'syllabus', 'slides', 'reading', 'assignment', 'announcement',
  'page', 'note', 'rubric', 'transcript', 'other'
);

create type parse_status as enum ('pending', 'parsing', 'parsed', 'skipped', 'failed');

-- A source document. One row per distinct piece of content we hold.
create table artifacts (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  course_id    uuid not null references courses(id) on delete cascade,
  kind         artifact_kind not null default 'other',
  title        text not null,
  source_url   text,
  canvas_id    text,
  blob_key     text,                          -- Vercel Blob object key
  content_hash text,                          -- sha256, makes re-sync idempotent
  byte_size    bigint,
  mime         text,
  page_count   int,
  parse_status parse_status not null default 'pending',
  parse_error  text,
  updated_at_source timestamptz,              -- Canvas's own updated_at
  -- "When is this material from", which drives recency weighting. Resolved by a
  -- documented precedence chain (lecture date in the filename, then the module
  -- position, then the Canvas updated_at). effective_date_source records which
  -- rule fired so we can spot rows that look populated but are guesses.
  effective_date        timestamptz,
  effective_date_source text,
  ingested_at  timestamptz not null default now(),
  unique (course_id, content_hash)
);

create table assignments (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references users(id) on delete cascade,
  course_id        uuid not null references courses(id) on delete cascade,
  canvas_id        text,
  title            text not null,
  description_html text,
  due_at           timestamptz,
  unlock_at        timestamptz,
  lock_at          timestamptz,
  points_possible  numeric,
  submission_types text[],
  html_url         text,
  workflow_state   text,
  submitted_at     timestamptz,
  score            numeric,
  grade            text,
  rubric_json      jsonb,
  updated_at_source timestamptz,
  synced_at        timestamptz not null default now(),
  unique (course_id, canvas_id)
);

create table announcements (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  course_id  uuid not null references courses(id) on delete cascade,
  canvas_id  text,
  title      text not null,
  body_html  text,
  author     text,
  posted_at  timestamptz,
  html_url   text,
  synced_at  timestamptz not null default now(),
  unique (course_id, canvas_id)
);

create type event_kind as enum ('exam', 'quiz', 'lecture', 'office_hours', 'deadline', 'milestone');

create table events (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  course_id  uuid not null references courses(id) on delete cascade,
  kind       event_kind not null,
  title      text not null,
  starts_at  timestamptz,
  ends_at    timestamptz,
  source_ref text
);

-- ---------------------------------------------------------------------------
-- semantic layer
-- ---------------------------------------------------------------------------

create type chunk_source as enum ('body', 'summary');

-- Chunks carry every retrieval filter on the row itself. Citation fields
-- (page, section) are not optional in spirit: a chunk that cannot say where it
-- came from is a chunk we cannot cite, and uncitable context is the failure mode
-- of every RAG-for-school product.
create table chunks (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users(id) on delete cascade,
  course_id     uuid not null references courses(id) on delete cascade,
  artifact_id   uuid not null references artifacts(id) on delete cascade,
  ordinal       int not null,
  -- The embedded text, which carries its own breadcrumb header:
  --   [ECON 101] Lecture 7 - Elasticity p18 (Price Elasticity of Demand)
  -- Prefixing the header before embedding is a cheap approximation of
  -- contextual retrieval and it measurably helps a chunk survive fusion.
  text          text not null,
  -- Denormalized onto the row so the weighted tsvector can rank a title match
  -- above a body match without a join.
  artifact_title text,
  heading       text,
  chunk_source  chunk_source not null default 'body',
  embedding     vector(1536),
  page          int,
  section       text,
  token_count   int,
  search_vector tsvector,
  created_at    timestamptz not null default now(),
  unique (artifact_id, ordinal)
);

-- Weighted tsvector, trigger-maintained rather than a generated column so that
-- re-embedding a chunk does not pointlessly rebuild it. Weight A is the
-- title/heading ("what is this"), weight B is the body ("what does it say"), so
-- a natural-language query ranks the right lecture above a passing mention.
create or replace function chunks_update_search_vector() returns trigger as $fn$
begin
  new.search_vector :=
    setweight(to_tsvector('english', coalesce(new.artifact_title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(new.heading, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(new.text, '')), 'B');
  return new;
end;
$fn$ language plpgsql;

create trigger chunks_search_vector_trigger
  before insert or update of text, artifact_title, heading
  on chunks
  for each row execute function chunks_update_search_vector();

create table concepts (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references users(id) on delete cascade,
  course_id          uuid not null references courses(id) on delete cascade,
  name               text not null,
  definition         text,
  first_seen_artifact_id uuid references artifacts(id) on delete set null,
  unique (course_id, name)
);

create type learning_event_kind as enum (
  'question_asked', 'wrong_answer', 'misunderstanding_corrected',
  'quiz_result', 'study_session', 'mastery_update'
);

create table learning_events (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  course_id   uuid references courses(id) on delete cascade,
  concept_id  uuid references concepts(id) on delete set null,
  kind        learning_event_kind not null,
  detail_json jsonb,
  occurred_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- operations
-- ---------------------------------------------------------------------------

create type sync_status as enum ('running', 'success', 'partial', 'failed');

create table sync_runs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  course_id   uuid references courses(id) on delete cascade,
  device_id   uuid references devices(id) on delete set null,
  status      sync_status not null default 'running',
  counts_json jsonb,
  error       text,
  started_at  timestamptz not null default now(),
  finished_at timestamptz
);

-- Powers "what changed in Canvas" today and the proactive layer later. Written
-- from day one even though nothing reads it yet: the history is only valuable if
-- we have been collecting it since before we needed it.
create table changes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  course_id   uuid not null references courses(id) on delete cascade,
  entity_type text not null,                  -- assignment | announcement | artifact
  entity_id   uuid,
  field       text not null,
  old_value   text,
  new_value   text,
  significance int not null default 0,         -- 0 routine, 1 notable, 2 urgent
  detected_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- indexes
-- ---------------------------------------------------------------------------

create index on courses (user_id, semester_id);
create index on artifacts (course_id, kind);
create index on artifacts (user_id, content_hash);
create index on assignments (user_id, due_at);
create index on assignments (course_id, due_at);
create index on announcements (course_id, posted_at desc);
create index on events (user_id, starts_at);
create index on chunks (course_id);
create index on chunks (artifact_id, ordinal);
create index on chunks using gin (search_vector);
create index on changes (course_id, detected_at desc);
create index on sync_runs (user_id, started_at desc);
create index on learning_events (user_id, course_id, occurred_at desc);

-- Supports the recency term without a sequential scan. A partial index on
-- effective_date alone would not help, because the planner cannot use it for the
-- fallback side of the coalesce.
create index on artifacts ((coalesce(effective_date, ingested_at)));

-- HNSW, not ivfflat: ivfflat's list count is meaningless until a corpus exists
-- and it needs a rebuild after every large sync, which is exactly the wrong
-- operational profile for a product that ingests continuously.
create index on chunks using hnsw (embedding vector_cosine_ops);

-- ---------------------------------------------------------------------------
-- row level security
-- ---------------------------------------------------------------------------

alter table users           enable row level security;
alter table devices         enable row level security;
alter table mcp_grants      enable row level security;
alter table semesters       enable row level security;
alter table courses         enable row level security;
alter table artifacts       enable row level security;
alter table assignments     enable row level security;
alter table announcements   enable row level security;
alter table events          enable row level security;
alter table chunks          enable row level security;
alter table concepts        enable row level security;
alter table learning_events enable row level security;
alter table sync_runs       enable row level security;
alter table changes         enable row level security;

create policy "own row" on users
  for all using (auth_user_id = auth.uid());

-- Every other table is owned through users.id. The subselect is intentionally
-- explicit rather than clever: this policy is the security boundary and should
-- be readable by anyone auditing it.
do $$
declare t text;
begin
  foreach t in array array[
    'devices', 'mcp_grants', 'semesters', 'courses', 'artifacts', 'assignments',
    'announcements', 'events', 'chunks', 'concepts', 'learning_events',
    'sync_runs', 'changes'
  ] loop
    execute format(
      'create policy "own rows" on %I for all using (
         user_id = (select id from users where auth_user_id = auth.uid())
       )', t
    );
  end loop;
end $$;
