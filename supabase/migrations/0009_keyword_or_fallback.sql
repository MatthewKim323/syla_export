-- Keyword search: fall back from AND to OR.
--
-- websearch_to_tsquery joins terms with AND, which is right for a search box
-- and wrong for a sentence. Measured on the real corpus: "explain what an
-- interaction term is in regression" returned zero keyword hits, because no
-- single chunk contains all of "explain", "interaction", and "regression".
-- Students ask in sentences, so the AND form silently disabled half of hybrid
-- search for most real questions.
--
-- The fallback keeps both behaviours. websearch_to_tsquery runs first, so
-- quoted phrases and -exclusions still work for anyone who uses them. Only when
-- that yields nothing do we retry with every lexeme OR'd together, which
-- to_tsvector has already stripped of stopwords for us.

create or replace function syla_search_keyword(
  p_user     uuid,
  p_courses  uuid[],
  p_query    text,
  p_limit    int default 40,
  p_offset   int default 0
)
returns table (
  chunk_id     uuid,
  artifact_id  uuid,
  course_id    uuid,
  text         text,
  page         int,
  section      text,
  artifact_title text,
  kind         artifact_kind,
  source_url   text,
  effective_date timestamptz,
  course_code  text,
  math_score   real,
  score        double precision
)
language plpgsql
stable
set statement_timeout = '8s'
as $$
declare
  v_tsq tsquery;
  v_hits int;
begin
  v_tsq := websearch_to_tsquery('english', p_query);

  select count(*) into v_hits
  from chunks c
  where c.user_id = p_user
    and (p_courses is null or c.course_id = any(p_courses))
    and c.search_vector @@ v_tsq
  limit 1;

  if coalesce(v_hits, 0) = 0 then
    -- Every lexeme, OR'd. to_tsvector has already removed stopwords, so
    -- "what", "is", and "an" never reach the query and cannot dilute ranking.
    select array_to_string(tsvector_to_array(to_tsvector('english', p_query)), ' | ')::tsquery
      into v_tsq;
  end if;

  -- An empty query (all stopwords) would match everything; return nothing.
  if v_tsq is null or v_tsq::text = '' then
    return;
  end if;

  return query
  with ranked as (
    select
      c.id, c.artifact_id, c.course_id, c.text, c.page, c.section,
      c.artifact_title, c.math_score,
      -- Explicit cast: ts_rank returns real, and plpgsql RETURN QUERY checks
      -- the result type strictly where a plain SQL function would coerce it.
      ts_rank(c.search_vector, v_tsq)::double precision as raw_score
    from chunks c
    where c.user_id = p_user
      and (p_courses is null or c.course_id = any(p_courses))
      and c.search_vector @@ v_tsq
    order by raw_score desc
    limit greatest(p_limit * 3, 120) + p_offset
  )
  select
    r.id, r.artifact_id, r.course_id, r.text, r.page, r.section,
    r.artifact_title, a.kind, a.source_url, a.effective_date, co.code,
    r.math_score, r.raw_score
  from ranked r
  join artifacts a on a.id = r.artifact_id
  join courses  co on co.id = r.course_id
  order by r.raw_score desc
  limit p_limit offset p_offset;
end;
$$;

revoke all on function syla_search_keyword from public, anon;
grant execute on function syla_search_keyword to service_role;
