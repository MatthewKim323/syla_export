-- What each student actually costs.
--
-- The unit economics behind $8 were modelled from one corpus: $0.34 to ingest
-- two courses, $0.0002 a query. Those are estimates, and pricing built on
-- estimates is only ever right by accident. This records what was really spent,
-- per student, per operation.
--
-- Rows are written by the paths that call a model and nowhere else, so the sum
-- of this table is the OpenAI bill.
create table usage_costs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  -- embed | contextualize | rerank
  operation   text not null,
  model       text not null,
  input_tokens  integer not null default 0,
  output_tokens integer not null default 0,
  -- Stored rather than derived, because prices change and a historical row
  -- should still say what it cost at the time.
  cost_usd    numeric(12, 8) not null default 0,
  occurred_at timestamptz not null default now()
);

create index on usage_costs (user_id, occurred_at desc);
create index on usage_costs (occurred_at desc);

alter table usage_costs enable row level security;

-- A student may read their own spend. Nobody may write through this path:
-- inserts come from the service role in the routes that actually call a model.
create policy "read own usage" on usage_costs
  for select using (
    user_id in (select id from users where auth_user_id = auth.uid())
  );

comment on table usage_costs is
  'Measured model spend per student. The sum of cost_usd should track the provider invoice.';
