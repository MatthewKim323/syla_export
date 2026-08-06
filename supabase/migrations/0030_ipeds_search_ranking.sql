-- Prefer the likely campus for short, ambiguous searches without compromising
-- exact-name and exact-alias matches. IPEDS institution_size is a five-level
-- bucket, so it is useful as a tie-breaker but never as the primary match.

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
    case when lower(unaccent(i.name)) = v_query then 0 else 1 end,
    i.degree_granting desc,
    coalesce(i.institution_size, 0) desc,
    case
      when exists (
        select 1
        from unnest(i.aliases) alias
        where lower(unaccent(alias)) = v_query
      ) then 0
      when lower(unaccent(i.name)) like v_query || '%' then 1
      else 2
    end,
    greatest(
      similarity(lower(unaccent(i.name)), v_query),
      word_similarity(v_query, i.search_text)
    ) desc,
    length(i.name),
    i.name,
    i.state
  limit v_limit;
end;
$$;

revoke all on function search_institutions from public, anon, authenticated;
grant execute on function search_institutions to service_role;
