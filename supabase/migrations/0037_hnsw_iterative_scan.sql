-- 0037: course-filtered vector search must not starve.
--
-- Found by the retrieval eval's isolation suite, not by a user report, which
-- is the way to find this one: the symptom is silent.
--
-- THE BUG. syla_search_vector orders by HNSW distance and then filters by
-- course. An HNSW index scan walks the graph once, hands back its ef_search
-- nearest neighbours, and stops. When the query is semantically at home in a
-- *different* course — "explain the substitution effect" asked inside the
-- statistics course — every one of those neighbours is an economics chunk, the
-- course filter discards them all, and the function returns zero rows without
-- an error. Retrieval then silently degrades to keyword-only for exactly the
-- queries where course scoping matters most, and the relevance floor is left
-- judging keyword matches with no semantic candidates at all.
--
-- Measured on the live corpus before this migration:
--
--   "explain the substitution effect" scoped to STAT 210:
--     keyword hits 38, vector hits 0, no stage error recorded
--
-- THE FIX. pgvector 0.8.0 added iterative index scans for precisely this
-- shape: when the filter discards too much, the scan resumes walking the graph
-- until the limit is satisfied or max_scan_tuples is reached. relaxed_order
-- allows the resumed batches to interleave slightly out of distance order,
-- which costs nothing here because the outer query re-sorts by score anyway.
--
-- Applied with set_config(..., is_local := true) inside a plpgsql body rather
-- than a CREATE FUNCTION ... SET clause: attaching a custom extension GUC to
-- proconfig requires a parameter ACL that Supabase's postgres role does not
-- hold, while setting the same GUC at runtime is unrestricted. is_local scopes
-- it to the surrounding transaction, so a pooled connection can never inherit
-- it — the same isolation the statement_timeout below already has.
--
-- plan_cache_mode is the price of plpgsql, and it is not optional. A
-- language sql function inlines into its caller and is planned fresh against
-- the index every time; plpgsql caches plans, and from the sixth execution on
-- a pooled connection Postgres may switch to a generic plan that abandons the
-- HNSW index for a sequential scan. Measured: isolated calls fast and full of
-- rows, sustained runs timing out at 8s with an empty vector stage, failures
-- landing on whichever questions drew a warmed connection. force_custom_plan
-- re-plans per call, which costs milliseconds and keeps the index.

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
language plpgsql
stable
set statement_timeout = '8s'
set plan_cache_mode = 'force_custom_plan'
as $$
begin
  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);

  return query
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
end;
$$;

revoke all on function syla_search_vector from public, anon;
grant execute on function syla_search_vector to service_role;
