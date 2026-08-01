-- Contextual retrieval.
--
-- A chunk pulled out of a slide deck loses everything that made it meaningful.
-- Measured on the real corpus: the slide answering "how is my grade calculated"
-- reads in full "Course Information: Final Grades. Tests: 2 midterms and 1
-- final = 40%". Nothing in it says it is about how a grade is computed, so it
-- never entered the candidate set and no amount of reranking could rescue it.
--
-- The fix is to have a small model write a sentence situating each chunk inside
-- its document, and to embed that alongside the body. Published measurements
-- put this at a 35% reduction in retrieval failure on its own, 49% once the
-- keyword index sees it too, which it does here automatically because the
-- weighted tsvector is built from the same text.
--
-- Stored separately from `text` so the original extraction is never lost and
-- the context can be regenerated with a better prompt without re-parsing.
alter table chunks add column context text;

comment on column chunks.context is
  'Model-written sentence situating this chunk in its document. Embedded with the body; see docs/RETRIEVAL.md.';
