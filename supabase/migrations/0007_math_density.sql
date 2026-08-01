-- Equation-density score per chunk.
--
-- Detection is cheap and local, so it runs on every chunk at ingest. Recovery
-- (a vision pass) is roughly a hundred times the cost of embedding and runs
-- only where this score says there is something to recover.
--
-- Storing the score rather than a boolean keeps the threshold tunable without
-- re-parsing the corpus: raising or lowering the bar becomes a query change.

alter table chunks add column math_score real not null default 0;

-- Partial: only the flagged tail is ever queried, and on a real corpus that is
-- around a tenth of rows.
create index chunks_math_score_idx on chunks (course_id, math_score)
  where math_score >= 0.3;

comment on column chunks.math_score is
  'Equation-density heuristic, 0 to 1. See packages/core/src/mathdetect.ts and docs/MATH.md.';
