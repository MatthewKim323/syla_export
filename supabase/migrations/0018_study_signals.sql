-- What a student keeps coming back to.
--
-- Syla sees one honest thing about how a student studies: what they ask, when,
-- and whether their own materials answered it. That is a narrow view and it is
-- deliberately kept narrow. We never see their answer, their grade, or whether
-- they understood. So this table records observations, never judgements: "asked
-- about elasticity on four separate days" is a fact, "does not understand
-- elasticity" is a verdict about a person that we have no standing to store.
--
-- The embedding is the query embedding that retrieval already computed to
-- answer the question. Reusing it is what makes recurring-topic detection cost
-- nothing: no extra model call, ever.
--
-- Only recorded for tiers whose plan sets learningMemory. Recording data for a
-- feature a student does not have is collection without purpose, which is the
-- exact thing a privacy policy is supposed to forbid.
create table study_signals (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  -- Null when the question was not scoped to one course. Cascades rather than
  -- nulling: deleting a course promises to remove what Syla derived from it,
  -- and "asked about elasticity on four days" is derived from it.
  course_id   uuid references courses(id) on delete cascade,
  query       text not null,
  -- Nullable: the embedding provider is allowed to be down, and a signal with
  -- no vector still counts toward attention even if it cannot join a cluster.
  embedding   vector(1536),
  -- Which tool asked. Distinguishes a student searching from a client probing.
  tool        text not null,
  result_count integer not null default 0,
  -- Best true cosine before boosts. Low or null means their materials did not
  -- answer, which is a gap worth surfacing rather than a failure worth hiding.
  top_score   real,
  occurred_at timestamptz not null default now()
);

create index on study_signals (user_id, occurred_at desc);

alter table study_signals enable row level security;

-- A student may read and delete their own history, and nothing else may.
-- Deletion is a first-class operation here rather than a support request: a
-- record of what someone struggled with should be theirs to erase.
create policy "read own study signals" on study_signals
  for select using (
    user_id in (select id from users where auth_user_id = auth.uid())
  );

create policy "delete own study signals" on study_signals
  for delete using (
    user_id in (select id from users where auth_user_id = auth.uid())
  );

comment on table study_signals is
  'Observed study attention: what was asked, when, and whether the corpus answered. Observations only, never judgements about the student.';
