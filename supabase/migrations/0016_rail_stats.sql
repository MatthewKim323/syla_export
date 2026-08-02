-- Per-course counts for the sidebar.
--
-- The rail renders on every page load and needs two numbers per course: how
-- many notes are ready to read, and whether there are any lecture slides at
-- all. That second one is what lets an empty course explain itself. A course
-- row showing nothing, with no reason given, reads as broken; "no lecture
-- slides synced yet" reads as accurate.
--
-- Counted here rather than in JavaScript for the reason recorded in
-- 0011_course_stats.sql: PostgREST caps a response at 1000 rows, so a count
-- done by fetching rows and measuring the array silently stops going up. That
-- bug shipped once already and read as authoritative because it was a round
-- number.

create or replace view course_note_stats
with (security_invoker = true) as
select
  c.id      as course_id,
  c.user_id,
  count(distinct n.id) filter (where n.status = 'ready')    as notes_ready,
  count(distinct n.id) filter (where n.status in ('queued', 'writing')) as notes_pending,
  count(distinct n.id) filter (where n.status = 'degraded') as notes_degraded,
  -- Decks we could write a note from. The gap between this and notes_ready is
  -- exactly what the rail offers to generate.
  count(distinct a.id) filter (
    where a.kind = 'slides' and a.parse_status = 'parsed'
  ) as slide_decks
from courses c
left join lecture_notes n on n.course_id = c.id
left join artifacts     a on a.course_id = c.id
group by c.id, c.user_id;

comment on view course_note_stats is
  'Per-course note and slide-deck counts for the sidebar. security_invoker so the querying user''s RLS applies to the underlying tables. See docs/DASHBOARD.md.';
