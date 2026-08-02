-- Lecture notes.
--
-- A note is written once per deck and then rendered many ways. That split is
-- the whole design, and it exists because of a cost fact: on the text-first
-- path the output tokens are roughly 79% of the bill, so anything that causes
-- a second generation is the single most expensive mistake available.
--
-- Students disagree about how notes should read. Some want plain language and
-- nothing else; some want the precise statement underneath it; some want it as
-- questions and answers. If that preference varied the prompt, every change to
-- a setting would be a regeneration: a second bill, and a thirty-second wait
-- for content we already had. So the note carries every layer, and the reader
-- shows the layers that student asked for. Changing the preference is a
-- re-render. It is instant and it is free.
--
-- See docs/NOTES.md for the generation pipeline and docs/DASHBOARD.md for how
-- these are read.

-- 'plus' is the tier that fuses a lecture recording with the slides.
-- 'lecture_note' distinguishes a note we generated from a note a student wrote
-- and uploaded, which already lives in this enum as 'note'. The two must never
-- rank the same: a student's own notes may be wrong, and ours are derived from
-- a source that is already indexed.
--
-- New enum values cannot be *used* until the transaction that adds them
-- commits, so nothing below refers to either one.
alter type subscription_tier add value if not exists 'plus';
alter type artifact_kind     add value if not exists 'lecture_note';

-- How this student wants notes written.
--
-- Captured at onboarding by showing real writing samples and asking which one
-- reads right, rather than by asking an abstract question about register.
-- Defaults matter more than the setting does, because most people never open
-- settings: plain language, formal layer hidden.
alter table users add column note_prefs jsonb not null default
  '{"voice":"plain","formal":false,"depth":"full"}'::jsonb;

comment on column users.note_prefs is
  'Render preferences for lecture notes: voice, whether to show the formal layer, and depth. Read at render time, never at generation time. See docs/NOTES.md.';

create table lecture_notes (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references users(id) on delete cascade,
  course_id      uuid not null references courses(id) on delete cascade,

  -- The deck this was written from, and the transcript if one was fused in.
  artifact_id    uuid not null references artifacts(id) on delete cascade,
  transcript_id  uuid references artifacts(id) on delete set null,

  -- content_hash of the deck, plus the transcript's hash when there is one.
  -- This is what makes a re-sync free: Canvas re-lists every file on every
  -- sync, so without it a student pays to rewrite notes that did not change.
  source_hash    text not null,

  -- 'slides' or 'fused'. A course can hold both for the same lecture when a
  -- recording arrives after the deck, and the fused one wins in the reader.
  tier           text not null default 'slides',

  status         text not null default 'queued',
  -- queued | writing | ready | degraded | failed
  --
  -- 'degraded' is its own state rather than a flavour of ready. It means the
  -- note exists but cited a slide page that is not in the deck, so the bad
  -- citations were stripped. A fabricated citation is worse than no citation,
  -- and the reader has to be able to say which one this is.
  error          text,

  model          text,
  doc            jsonb,           -- the LectureNote, all layers. See packages/core.
  lecture_number int,
  lecture_date   timestamptz,

  -- Per-note cost, recorded from day one. Cost per student was named as a risk
  -- in docs/PLAN.md §8 and this feature is where it stops being hypothetical.
  input_tokens   int,
  output_tokens  int,
  cost_usd       numeric(10, 6),

  created_at     timestamptz not null default now(),

  -- One note per deck version per tier. A changed deck produces a new row
  -- rather than overwriting, so a student who read a note before the professor
  -- edited the slides can still see what they read.
  unique (artifact_id, source_hash, tier)
);

-- The rail lists notes per course, newest first, and that is the only query
-- that runs on every page load.
create index lecture_notes_course_idx
  on lecture_notes (course_id, lecture_date desc nulls last);

-- The pre-warm job and the reader both ask "is there a ready note for this
-- deck", which is a lookup, not a scan.
create index lecture_notes_artifact_idx on lecture_notes (artifact_id, status);

comment on table lecture_notes is
  'Generated lecture notes. One row per deck version per tier; doc holds every render layer. See docs/NOTES.md.';
comment on column lecture_notes.source_hash is
  'Deck content_hash, plus the transcript hash when fused. Re-syncing an unchanged deck must not cost anything.';
comment on column lecture_notes.doc is
  'The LectureNote. Carries plain, formal, and question/answer layers plus a mustKnow flag, so preference changes re-render instead of regenerating.';

-- Quizzes, flashcards, and cheat sheets.
--
-- Generated from the note rather than from the slides: the note is ~3k tokens
-- of already-distilled and already-validated content against ~80k for a deck,
-- so it is both an order of magnitude cheaper and strictly better input.
create table study_artifacts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  note_id    uuid not null references lecture_notes(id) on delete cascade,
  kind       text not null,          -- quiz | flashcards | cheatsheet
  doc        jsonb not null,
  model      text,
  cost_usd   numeric(10, 6),
  created_at timestamptz not null default now(),
  unique (note_id, kind)
);

comment on table study_artifacts is
  'Quizzes, flashcards, and cheat sheets, generated from a lecture note and cached. See docs/NOTES.md.';

-- RLS, same shape as every other table: ownership runs through users.id, and
-- the subselect stays explicit because this policy is the security boundary.
alter table lecture_notes   enable row level security;
alter table study_artifacts enable row level security;

create policy "own rows" on lecture_notes
  for all using (
    user_id = (select id from users where auth_user_id = auth.uid())
  );

create policy "own rows" on study_artifacts
  for all using (
    user_id = (select id from users where auth_user_id = auth.uid())
  );
