-- What went wrong, not just that something did.
--
-- A sync run recorded its status, its counts, and how it reached files. When
-- the status was 'partial' it meant "some data was lost" and nothing anywhere
-- said which data or why. The warnings existed: the collector produces them
-- with real detail, the ingest endpoint reads them to decide the status, and
-- then dropped them on the floor.
--
-- Found by trying to diagnose the one live course in the system. It has synced
-- five times over three days, every run came back partial, every run returned
-- zero assignments for a class that is currently running, and there was no way
-- to find out why. An operations page that reports "partial" and cannot say
-- more is a page that tells you to go and look at something you cannot see.
alter table sync_runs add column if not exists warnings text[];

comment on column sync_runs.warnings is
  'Collector warnings verbatim: blocked endpoints, truncated pagination, files reached through modules. The reason a run is partial.';
