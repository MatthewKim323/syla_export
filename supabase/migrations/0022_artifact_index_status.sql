-- Whether a file is actually findable.
--
-- `parse_status` answers "did we read it", which is not the question a student
-- is asking when they wonder whether their stuff is in there. A file can parse
-- perfectly and still be invisible if its chunks never got embedded, and it can
-- sit at 'pending' while being fully searchable because the status was written
-- before the work finished. Both are true of this corpus right now: two
-- artifacts are 'pending' with embeddings, and fifteen are 'skipped' with no
-- explanation reaching any screen.
--
-- So searchability is derived from the chunks that exist rather than trusted
-- from a status column, and this view is the one place that derivation lives.
--
-- security_invoker so the caller's RLS applies. Without it a view over
-- per-user tables becomes a hole straight through them.
create or replace view artifact_index_status
with (security_invoker = true) as
select
  a.id            as artifact_id,
  a.user_id,
  a.course_id,
  a.title,
  a.kind,
  a.parse_status,
  a.parse_error,
  a.page_count,
  a.byte_size,
  a.mime,
  a.source_url,
  a.ingested_at,
  a.effective_date,
  coalesce(c.chunks, 0)   as chunks,
  coalesce(c.embedded, 0) as embedded
from artifacts a
left join (
  select artifact_id, count(*) as chunks, count(embedding) as embedded
  from chunks
  group by artifact_id
) c on c.artifact_id = a.id;

comment on view artifact_index_status is
  'Per-artifact indexing reality: chunks written and chunks embedded, derived rather than read from parse_status.';
