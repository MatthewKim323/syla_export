-- Per-course counts, computed in the database.
--
-- The dashboard previously fetched chunk rows and counted them in JavaScript.
-- PostgREST caps a response at 1000 rows by default, so a real corpus of 4,027
-- chunks rendered as "1,000 indexed" with no error anywhere. A count that
-- silently saturates is worse than a missing one: it looks authoritative.
--
-- Counting here also means the dashboard stops transferring tens of thousands
-- of rows to compute four numbers.
--
-- `materials` deliberately counts only parsed artifacts, matching what
-- list_courses reports over MCP. The two surfaces disagreed before: the
-- dashboard included skipped datasets and pending downloads, so a student saw
-- 309 materials for a course where 307 were actually searchable.

create or replace view course_stats
with (security_invoker = true) as
select
  c.id                                   as course_id,
  c.user_id,
  count(distinct a.id) filter (where a.parse_status = 'parsed')  as materials,
  count(distinct a.id) filter (where a.parse_status = 'pending') as pending,
  count(distinct a.id) filter (where a.parse_status = 'skipped') as skipped,
  count(distinct ch.id)                                          as chunks,
  count(distinct ch.id) filter (where ch.embedding is not null)  as embedded
from courses c
left join artifacts a on a.course_id = c.id
left join chunks   ch on ch.course_id = c.id
group by c.id, c.user_id;

comment on view course_stats is
  'Per-course counts. security_invoker so the querying user''s RLS applies to the underlying tables rather than the view owner''s.';
