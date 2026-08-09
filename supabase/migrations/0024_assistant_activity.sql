-- What each assistant actually asked for.
--
-- docs/PRODUCT.md §35 promises a student knows what is connected and what is
-- shared, and until now the second half of that was unanswerable. A student
-- could see that Claude held a token and had no way to find out what Claude had
-- read. "Trust us" is not a privacy control.
--
-- docs/RETRIEVAL.md §10 already describes this as shipped. It was not: nothing
-- in the codebase wrote a retrieval log. This is that table, widened from
-- retrieval to every tool call, because "what is due this week" discloses a
-- student's deadlines exactly as much as a material search discloses their
-- lecture notes, and a log that covers only one of them misrepresents the
-- other as private.
--
-- Deliberately records the shape of a request rather than its contents. The
-- query text is stored because a student needs to recognise what was asked; the
-- passages that came back are not, because copying course material into a
-- second table doubles the surface area of a leak to tell somebody something
-- they can already see by opening the class.
create table assistant_activity (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  -- The OAuth client id, resolvable to a name. Null for the legacy secret-URL
  -- grants, which is honest: those genuinely cannot say which client held them.
  client_id    text,
  tool         text not null,
  -- The student's own question, when the tool took one. Null for tools that
  -- take no query, like list_courses.
  query        text,
  -- Which classes were in scope, as the student would say it ("ECON 101", "all
  -- courses"). The scope is the disclosure: it is what left the account.
  course_scope text,
  result_count integer,
  latency_ms   integer,
  occurred_at  timestamptz not null default now()
);

-- The read pattern is always "this student, newest first".
create index on assistant_activity (user_id, occurred_at desc);

alter table assistant_activity enable row level security;

-- A student may read their own activity. Nobody may write through this path:
-- rows are inserted by the service role at the tool dispatch site, so a
-- compromised browser session cannot forge or erase a record of what was read.
create policy "read own activity" on assistant_activity
  for select using (
    user_id in (select id from users where auth_user_id = auth.uid())
  );

comment on table assistant_activity is
  'Every tool call an assistant made, for the student to inspect. Written by the service role at dispatch; readable only by the student it belongs to. See docs/OVERHAUL.md §7.4.';
