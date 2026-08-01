-- The partial unique index from 0005 cannot serve ON CONFLICT inference:
-- Postgres only matches a partial index when the statement repeats its WHERE
-- clause, which PostgREST's upsert has no way to express.
--
-- A plain unique index works instead. NULLs compare as distinct in a Postgres
-- unique index, so uploaded artifacts (which have no Canvas id) can still
-- coexist freely, which was the only reason the index was partial.

drop index if exists artifacts_course_canvas_id_key;

create unique index artifacts_course_canvas_id_key
  on artifacts (course_id, canvas_id);
