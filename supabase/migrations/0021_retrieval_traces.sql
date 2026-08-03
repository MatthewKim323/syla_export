-- Real questions, and what Syla actually returned for them.
--
-- The eval set is 35 questions I wrote by hand. They were written by someone
-- who knows how the retrieval works, which makes them the wrong questions: they
-- are phrased the way the system likes and they cover the failure modes I
-- already thought of. A student asks "wait what did he say about the giffen
-- thing" and there is nothing like that in the set.
--
-- So this records the question, the scope it was answered in, and the ranking
-- that came back, which is enough to re-run the same query against a changed
-- pipeline later and see whether the answer got better or just different. That
-- is the whole point of the word "replay": without the original ranking a
-- captured query is just a string, and comparing against it is guesswork.
--
-- What is deliberately NOT stored: passage text. It is already in `chunks`, and
-- a second copy is a second thing to delete when someone asks to be forgotten.
-- Rows hold chunk ids and scores, and resolve through a join.
create table retrieval_traces (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  query        text not null,
  -- Null means the search was unscoped. Not a foreign key: a trace should
  -- survive its course being deleted, because the ranking it recorded is still
  -- a valid measurement of the pipeline even when the corpus moves on.
  course_ids   uuid[],
  intent       text,
  -- Ordered results as returned: [{chunkId, artifactId, title, page, kind, score}]
  results      jsonb not null default '[]'::jsonb,
  -- Stage counters from RetrievalDebug. Enough to tell a ranking regression
  -- from a stage that silently stopped running.
  stats        jsonb not null default '{}'::jsonb,
  top_cosine   real,
  latency_ms   integer,
  -- Set by hand later when a trace is promoted into the eval set. Null means
  -- nobody has judged it yet, which is the normal state.
  verdict      text,
  occurred_at  timestamptz not null default now()
);

create index on retrieval_traces (user_id, occurred_at desc);
-- Unjudged first: the review tool's only query is "what have I not looked at".
create index on retrieval_traces (occurred_at desc) where verdict is null;

alter table retrieval_traces enable row level security;

-- Same standing as study history: a student may read and erase their own
-- questions, and nothing else may reach them through this path.
create policy "read own traces" on retrieval_traces
  for select using (
    user_id in (select id from users where auth_user_id = auth.uid())
  );

create policy "delete own traces" on retrieval_traces
  for delete using (
    user_id in (select id from users where auth_user_id = auth.uid())
  );

comment on table retrieval_traces is
  'Real queries and the ranking returned for them, for replay against a changed pipeline. No passage text: chunk ids only.';
