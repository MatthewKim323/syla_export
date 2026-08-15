-- 0040: the third layer of retrieval. See docs/PAGES.md.
--
-- Rendered page images live in the artifacts bucket under deterministic keys
-- (pages/{artifactId}/{page}.png), so the only state worth a column is how
-- far rendering got. Contiguous from page 1 by construction: the extension
-- renders in order and the server only advances the count when the next page
-- in sequence arrives, which is what makes an interrupted sync resumable and
-- a replayed upload idempotent.

alter table artifacts add column if not exists rendered_pages int not null default 0;

comment on column artifacts.rendered_pages is
  'Pages 1..N of this artifact that have a stored PNG render. Contiguous; advanced only in sequence by /api/artifacts/pages.';
