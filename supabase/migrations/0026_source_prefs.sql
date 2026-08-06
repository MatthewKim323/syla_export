-- Which external sources may continue updating a student's academic state.
--
-- This belongs to the account rather than a browser. A student who pauses
-- Canvas from the dashboard expects every paired browser to stop, while the
-- material already collected remains available until they delete it.
alter table users
  add column source_prefs jsonb not null default
    '{"canvas":{"enabled":true}}'::jsonb;

comment on column users.source_prefs is
  'Account-wide source controls. Disabling a source pauses future updates and preserves previously collected state.';
