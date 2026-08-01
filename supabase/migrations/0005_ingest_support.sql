-- Support for the ingest pipeline.

-- Artifacts are upserted by their Canvas id on every sync, but the existing
-- unique key is (course_id, content_hash) and a hash only exists after the file
-- has been downloaded. This gives the sync a stable key from the first pass.
-- Partial, because uploaded artifacts have no Canvas id and several of those
-- must be able to coexist.
create unique index artifacts_course_canvas_id_key
  on artifacts (course_id, canvas_id)
  where canvas_id is not null;

-- Text-native sources (Canvas pages, announcements, assignment descriptions)
-- arrive as HTML in the sync payload and never need a download or a parse pass.
-- Keeping their text here means the chunker has one input shape for everything,
-- rather than a special case for "content we already had".
alter table artifacts add column raw_content text;

-- Which route the collector used to reach a course's files. Worth recording
-- per sync: whether the Files tab is restricted varies by institution and is
-- the single biggest predictor of how much material a Brain will actually have.
alter table sync_runs add column files_via text;
