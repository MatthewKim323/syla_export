-- Failures, counted where every other count already lives.
--
-- course_stats reports what worked: parsed, pending, skipped, chunked,
-- embedded. It has never reported what did not, so a course with nine files
-- Syla could not read looked identical to a course with nine fewer files. The
-- student's own conclusion in that situation is "Syla does not have my
-- lectures", and they are right without ever being told why.
--
-- Added here rather than counted in the page for the reason recorded in
-- 0011_course_stats.sql: PostgREST caps a response at 1000 rows, so a count
-- taken by fetching rows and measuring the array silently stops going up.
--
-- `unembedded` is the other half of the same question. A chunk without an
-- embedding is text Syla holds and cannot find semantically, which is a
-- recoverable state with a button behind it, not a permanent one.
-- The two new columns are appended rather than slotted in beside the counts
-- they belong with. `create or replace view` can only add columns at the end:
-- putting `failed` next to `skipped`, where it reads better, fails outright
-- with "cannot change name of view column". Dropping and recreating instead
-- would take every dependent object with it, which is a much worse trade for
-- the sake of column order in a file nobody reads. Consumers select by name.
create or replace view course_stats
with (security_invoker = true) as
select
  c.id                                   as course_id,
  c.user_id,
  count(distinct a.id) filter (where a.parse_status = 'parsed')  as materials,
  count(distinct a.id) filter (where a.parse_status = 'pending') as pending,
  count(distinct a.id) filter (where a.parse_status = 'skipped') as skipped,
  count(distinct ch.id)                                          as chunks,
  count(distinct ch.id) filter (where ch.embedding is not null)  as embedded,
  count(distinct a.id) filter (where a.parse_status = 'failed')  as failed,
  count(distinct ch.id) filter (where ch.embedding is null)      as unembedded
from courses c
left join artifacts a on a.course_id = c.id
left join chunks   ch on ch.course_id = c.id
group by c.id, c.user_id;

comment on view course_stats is
  'Per-course counts, including what failed. security_invoker so the querying user''s RLS applies to the underlying tables rather than the view owner''s. Every number on the health page comes from here.';
