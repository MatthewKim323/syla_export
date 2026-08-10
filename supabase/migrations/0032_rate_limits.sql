-- Rate limits that survive leaving one machine.
--
-- The limiter was an in-memory Map in the serverless function. Every warm
-- instance kept its own counters, so the real ceiling was the configured rate
-- multiplied by however many instances were warm, and that multiplier rises
-- with traffic: the limit loosened exactly as load increased. `rate-limit.ts`
-- said so honestly and called it the right trade "at this stage". Hundreds of
-- students is not that stage, and the paths it guards are the ones that spend
-- money with someone else's credential.
--
-- A fixed window rather than a sliding one or a token bucket. Both of those are
-- better at smoothing bursts and both need either more state or more round
-- trips, and neither is what this is for: this is a spend ceiling, and a fixed
-- window's worst case is twice the rate across a window boundary, which is a
-- factor of two rather than a factor of however-many-instances.

create table rate_limits (
  bucket_key   text        not null,
  window_start timestamptz not null,
  count        integer     not null default 0,
  primary key (bucket_key, window_start)
);

-- Cleanup, and nothing else, reads by time.
create index rate_limits_window on rate_limits (window_start);

alter table rate_limits enable row level security;
-- No policy. Only the service role reaches this table: it is infrastructure,
-- not user data, and nobody should be able to read what anyone else is
-- spending or, worse, delete their own counter.

-- ---------------------------------------------------------------------------
-- consume
-- ---------------------------------------------------------------------------

-- One statement, one round trip, no read-then-write.
--
-- The obvious implementation is select-then-update, and it is wrong for the
-- same reason the Stripe webhook's replay check is: two concurrent requests
-- both read a count under the limit and both proceed. `insert .. on conflict do
-- update .. returning` is atomic against the primary key, so a request either
-- gets a number or waits for the one that is getting it.
create or replace function consume_rate_limit(
  p_key       text,
  p_limit     integer,
  p_window_ms integer
)
returns table (allowed boolean, remaining integer, retry_after_seconds integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_window_start timestamptz;
  v_window_end   timestamptz;
  v_count        integer;
begin
  if p_window_ms <= 0 then
    raise exception 'window must be positive, got %', p_window_ms;
  end if;

  -- Floor the clock to the window, so every instance agrees on which bucket
  -- "now" belongs to without any of them having to coordinate.
  v_window_start := to_timestamp(
    floor(extract(epoch from clock_timestamp()) * 1000 / p_window_ms)
      * p_window_ms / 1000.0
  );
  v_window_end := v_window_start + make_interval(secs => p_window_ms / 1000.0);

  insert into rate_limits as rl (bucket_key, window_start, count)
  values (p_key, v_window_start, 1)
  on conflict (bucket_key, window_start)
    do update set count = rl.count + 1
  returning rl.count into v_count;

  -- Counted first, compared second. A request that takes the count to exactly
  -- the limit is the last allowed one, not the first refused one.
  allowed   := v_count <= p_limit;
  remaining := greatest(0, p_limit - v_count);
  retry_after_seconds := case
    when v_count <= p_limit then 0
    -- At least a second. Zero reads to a client as "retry immediately", which
    -- turns a refusal into a spin.
    else greatest(1, ceil(extract(epoch from (v_window_end - clock_timestamp())))::integer)
  end;

  -- Opportunistic cleanup, on roughly one call in a thousand.
  --
  -- Every expired window is dead weight and there is no scheduled job in this
  -- project yet. Doing it here means the table maintains itself; doing it
  -- rarely and with a bound means no single request pays for a large sweep.
  -- An hour is far longer than any window configured above, so this can never
  -- delete a bucket still being counted against.
  if random() < 0.001 then
    delete from rate_limits
    where ctid in (
      select ctid from rate_limits
      where window_start < clock_timestamp() - interval '1 hour'
      limit 1000
    );
  end if;

  return next;
end;
$$;

revoke all on function consume_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function consume_rate_limit(text, integer, integer) to service_role;
