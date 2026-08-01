-- Retrieval primitives.
--
-- These two functions do candidate generation only. Ranking (authority,
-- recency, fusion, rerank, dedup) happens in application code, where it is
-- testable and tunable without a migration. The database's job is to produce a
-- good candidate set fast; the application's job is to order it well.
--
-- See docs/RETRIEVAL.md.

-- ---------------------------------------------------------------------------
-- vector search
-- ---------------------------------------------------------------------------

/*
  The two-stage CTE is not a style choice.

  pgvector can only use the HNSW index when the ORDER BY is the bare distance
  operator. Fold any multiplier into that ORDER BY and the planner abandons the
  index and sequentially scans every chunk in the table: milliseconds become
  seconds. So the inner query orders by pure distance and takes a generous slice,
  and everything else happens outside it.

  inner_limit scales with offset so deep pagination cannot silently return an
  empty page.
*/
create or replace function syla_search_vector(
  p_user       uuid,
  p_courses    uuid[],
  p_embedding  vector(1536),
  p_limit      int default 40,
  p_offset     int default 0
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
language sql
stable
-- Bounded here rather than per-connection: a pooled connection must never
-- inherit a timeout set by an unrelated request.
set statement_timeout = '8s'
as $$
  with candidates as (
    select
      c.id, c.artifact_id, c.course_id, c.text, c.page, c.section,
      c.artifact_title, c.math_score,
      1 - (c.embedding <=> p_embedding) as raw_score
    from chunks c
    where c.user_id = p_user
      and (p_courses is null or c.course_id = any(p_courses))
      and c.embedding is not null
    order by c.embedding <=> p_embedding   -- pure distance: keeps HNSW usable
    limit greatest(p_limit * 5, 100) + p_offset
  )
  select
    cand.id, cand.artifact_id, cand.course_id, cand.text, cand.page, cand.section,
    cand.artifact_title, a.kind, a.source_url, a.effective_date, co.code,
    cand.math_score, cand.raw_score
  from candidates cand
  join artifacts a on a.id = cand.artifact_id
  join courses  co on co.id = cand.course_id
  order by cand.raw_score desc
  limit p_limit offset p_offset;
$$;

-- ---------------------------------------------------------------------------
-- keyword search
-- ---------------------------------------------------------------------------

/*
  Always runs, and never depends on embeddings.

  A course that finished ingesting but not embedding still answers questions,
  and an embedding provider outage degrades quality instead of returning an
  error. websearch_to_tsquery rather than plainto_tsquery so quoted phrases and
  -exclusions work the way a student expects from a search box.

  The inner limit is deliberately larger than the outer one: distinct-on per
  artifact needs headroom, or one term-dense lecture consumes the whole result
  set before diversity can be enforced.
*/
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
language sql
stable
set statement_timeout = '8s'
as $$
  with q as (select websearch_to_tsquery('english', p_query) as tsq),
  ranked as (
    select
      c.id, c.artifact_id, c.course_id, c.text, c.page, c.section,
      c.artifact_title, c.math_score,
      ts_rank(c.search_vector, q.tsq) as raw_score
    from chunks c, q
    where c.user_id = p_user
      and (p_courses is null or c.course_id = any(p_courses))
      and c.search_vector @@ q.tsq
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
$$;

-- Callable by the app; the p_user argument is the isolation boundary and is
-- always supplied server-side from an authenticated identity, never by a client.
revoke all on function syla_search_vector from public, anon;
revoke all on function syla_search_keyword from public, anon;
grant execute on function syla_search_vector to service_role;
grant execute on function syla_search_keyword to service_role;
