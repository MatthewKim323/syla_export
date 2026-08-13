-- What Syla has said to a student, and what they have agreed to hear.
--
-- Syla has never sent an email. That is a defensible place to have started and
-- an indefensible place to launch from, because the product's worst failure is
-- silent: the extension stops running, material stops arriving, the assistant
-- keeps answering confidently from a version of the class that is two weeks
-- old, and nobody involved has any way to notice. The student concludes Syla is
-- wrong. They are right, and they will never know why.
--
-- Two tables' worth of concerns, kept in one place:
--
--   the ledger      every message sent, so sending is idempotent and a
--                   cooldown is enforceable rather than aspirational
--   the preference  what they want, honoured before anything is composed
--
-- The ledger is the important half. A daily job that decides who to email is
-- one bad deploy away from emailing everybody every day, and the only thing
-- standing between that and a student's inbox is a record of what already went
-- out. Writing it *after* a successful send, and checking it before composing
-- one, is what makes the job safe to run twice.

-- ---------------------------------------------------------------------------
-- the ledger
-- ---------------------------------------------------------------------------

create table notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,

  -- Which message this was: `sync_failed`, `sync_stale`. Text rather than an
  -- enum because adding a kind should not require a migration, and an unknown
  -- kind degrades to "we sent them something" rather than breaking a read.
  kind       text not null,

  -- Identifies *this* alert, not just its type. A student whose second course
  -- breaks the day after their first must still hear about it, so the key
  -- includes the courses involved and the cooldown is scoped to the key rather
  -- than to the kind alone.
  dedupe_key text not null,

  -- Kept for support. When somebody asks "did you email me about this", the
  -- answer should not be a shrug, and the subject line is what they will
  -- remember. Not the body: that is reconstructable and this table is read by
  -- humans.
  subject    text,

  sent_at    timestamptz not null default now()
);

-- The cooldown lookup: most recent message of this kind for this student.
create index notifications_cooldown
  on notifications (user_id, kind, sent_at desc);

-- The idempotency lookup: has this exact alert already gone out.
create index notifications_dedupe
  on notifications (user_id, dedupe_key, sent_at desc);

alter table notifications enable row level security;

-- Readable by the student it is about, and never writable from a session.
-- Only the dispatch job writes here, on the service role, immediately after a
-- provider accepts the message.
create policy "own notifications" on notifications
  for select using (
    user_id = (select id from users where auth_user_id = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- the preference
-- ---------------------------------------------------------------------------

alter table users
  -- Opt-out rather than opt-in, and this is a deliberate choice worth defending.
  -- These are transactional service messages about a thing the student
  -- connected and is paying attention to, not marketing. An alert nobody
  -- receives by default is an alert that does not exist, and the failure it
  -- reports is one they cannot otherwise detect.
  add column alerts_enabled boolean not null default true,

  -- Per-user, unguessable, and stable. Unsubscribing has to work from an email
  -- client with no session, no JavaScript and no images, which rules out
  -- anything that depends on being signed in. Rotating it on unsubscribe would
  -- break the List-Unsubscribe header of every message already delivered.
  add column unsubscribe_token text not null default encode(gen_random_bytes(24), 'hex');

-- The unsubscribe route resolves a student by this alone, so it must be unique
-- and it must be fast. Unique also asserts the default is actually generating
-- distinct values, which a constant default would not.
create unique index users_unsubscribe_token on users (unsubscribe_token);
