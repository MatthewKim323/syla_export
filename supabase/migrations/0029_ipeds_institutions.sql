-- Searchable U.S. institution directory sourced from IPEDS.
--
-- HD supplies canonical identity and location. IC supplies CALSYS, the
-- predominant calendar reported by the institution. The snapshot itself is
-- loaded by `pnpm --filter web ipeds:sync` so annual refreshes do not require
-- hand-editing a multi-megabyte migration.

create extension if not exists "pg_trgm";
create extension if not exists "unaccent";

create table institutions (
  unit_id              integer primary key,
  name                 text not null,
  aliases              text[] not null default '{}',
  address              text,
  city                 text not null,
  state                text not null,
  zip                  text,
  website              text,
  sector               smallint,
  level                smallint,
  control              smallint,
  degree_granting      boolean not null default false,
  locale               smallint,
  institution_size     smallint,
  longitude            double precision,
  latitude             double precision,
  calendar_code        smallint check (calendar_code between 1 and 7),
  calendar_label       text,
  calendar             academic_calendar_kind,
  data_year            smallint not null,
  source_current       boolean not null default true,
  search_text          text not null,
  imported_at          timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create index institutions_search_trgm
  on institutions using gin (search_text gin_trgm_ops)
  where source_current;
create index institutions_state_name
  on institutions (state, name)
  where source_current;
create index institutions_calendar
  on institutions (calendar)
  where source_current and calendar is not null;

create table institution_directory_releases (
  data_year       smallint primary key,
  row_count       integer not null check (row_count > 0),
  directory_url   text not null,
  calendar_url    text not null,
  imported_at     timestamptz not null default now()
);

alter table users
  add column institution_unit_id integer references institutions(unit_id) on delete set null;

create index users_institution_unit_id
  on users (institution_unit_id)
  where institution_unit_id is not null;

alter table institutions enable row level security;
alter table institution_directory_releases enable row level security;

-- The browser never reads this table directly. An authenticated API route
-- calls this function with the service role, keeping ranking and row exposure
-- at one narrow boundary.
create or replace function search_institutions(
  p_query text,
  p_limit integer default 8
)
returns table (
  unit_id integer,
  name text,
  city text,
  state text,
  website text,
  calendar_code smallint,
  calendar_label text,
  calendar academic_calendar_kind
)
language plpgsql
stable
set statement_timeout = '3s'
as $$
declare
  v_query text;
  v_limit integer;
begin
  v_query := lower(unaccent(regexp_replace(trim(coalesce(p_query, '')), '\s+', ' ', 'g')));
  v_limit := least(greatest(coalesce(p_limit, 8), 1), 20);

  if length(v_query) < 2 then
    return;
  end if;

  return query
  select
    i.unit_id,
    i.name,
    i.city,
    i.state,
    i.website,
    i.calendar_code,
    i.calendar_label,
    i.calendar
  from institutions i
  where i.source_current
    and (
      i.search_text like '%' || v_query || '%'
      or i.search_text % v_query
    )
  order by
    case
      when lower(unaccent(i.name)) = v_query then 0
      when exists (
        select 1
        from unnest(i.aliases) alias
        where lower(unaccent(alias)) = v_query
      ) then 1
      when lower(unaccent(i.name)) like v_query || '%' then 2
      when i.search_text like '% ' || v_query || '%' then 3
      else 4
    end,
    greatest(
      similarity(lower(unaccent(i.name)), v_query),
      word_similarity(v_query, i.search_text)
    ) desc,
    i.name,
    i.state
  limit v_limit;
end;
$$;

revoke all on function search_institutions from public, anon, authenticated;
grant execute on function search_institutions to service_role;

comment on table institutions is
  'Locally searched IPEDS institution directory. Refreshed by tools/sync-ipeds.mts.';
comment on column institutions.unit_id is
  'Stable six-digit IPEDS UNITID used to join NCES datasets.';
comment on column institutions.calendar is
  'Quarter or semester only when CALSYS maps directly. Other systems remain null.';
comment on column institutions.calendar_code is
  'Raw IPEDS CALSYS value: 1 semester, 2 quarter, 3 trimester, 4 four-one-four, 5 hybrid, 6 differs by program, 7 continuous.';
comment on column users.institution_unit_id is
  'Exact IPEDS institution selected by the student. Null means a manual or non-U.S. school.';
