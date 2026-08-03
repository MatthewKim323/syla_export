-- When the student last acknowledged what changed.
--
-- The extension badges the toolbar icon when a sync turns up something that
-- moves a deadline or adds work. Without a high-water mark that badge is either
-- permanent, which trains people to ignore it, or it clears on its own, which
-- means the one change that mattered can vanish before it is ever seen.
--
-- A timestamp rather than a per-event read table: the question being answered
-- is "is there anything since you last looked", and per-event state is a lot of
-- rows to maintain for a dot.
alter table users add column if not exists changes_seen_at timestamptz;

comment on column users.changes_seen_at is
  'High-water mark for the extension change badge. Null means never acknowledged, so everything in the window counts as new.';
