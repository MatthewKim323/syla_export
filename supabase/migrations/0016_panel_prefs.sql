-- Panel preferences and the assignment a student is working on.
--
-- Both live on users rather than in the browser so they follow the student to
-- any machine they sign in from, and so the web dashboard can edit them later
-- without the extension being the only writer.
alter table users
  add column panel_prefs jsonb not null default '{}'::jsonb,
  add column active_assignment_id uuid references assignments(id) on delete set null;

comment on column users.panel_prefs is
  'Client-rendered display preferences: accent, position, what the collapsed pill shows. Never used for authorization.';
comment on column users.active_assignment_id is
  'What the student said they are working on. Narrows retrieval and lets tools name the task.';
