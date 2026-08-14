# LOAD AND CHAOS LAB

First measured 2026-08-15 against a local production build (`pnpm build &&
pnpm start`) talking to the live Supabase project, with throwaway identities
provisioned and removed by the harness. `pnpm --filter web loadtest` is the
suite; run it on a stable network before any launch-scale event, because the
numbers below were taken through a flaky residential connection and the
outliers say so.

Local topology is one Node process; production is Vercel Fluid Compute with
warm instances and spread arrivals. Error behaviour and counter correctness
transfer directly; absolute latency transfers only approximately. The
assertions therefore gate hard on errors and correctness, and gate latency
only at thresholds a healthy warm instance clears comfortably.

---

## SCENARIOS AND WHAT THEY PROVED

| scenario | shape | result |
|---|---|---|
| public-surge | 200 landing hits @ 20-way, 100 login | 0 errors, landing p50 ~230ms, p95 0.7–1.2s |
| waitlist-burst | 100 distinct IPs @ 15-way + 20 from one IP | crowd 100/100 admitted, 0 errors; flooder 15/20 met 429 |
| ssr-concurrency | 50 signed-in /home renders @ 25-way, warmed | 0 errors, 50/50 sessions held, p95 1.5–2.2s |
| mcp-storm | 90 tools/call @ 10-way against a 60/min limit | 0 HTTP errors; exactly 60 admitted, 30 refused in-band |
| ingest-storm | 30 identical payload deliveries @ 6-way | 0 errors, exactly 1 row stored |

Zero server errors in any scenario, in any run, including the degraded ones.

## FINDINGS WORTH REMEMBERING

**1. Cold-start stampede compounds.** 25 workers hitting a cold instance
simultaneously produced p95 13.7s on the first volley; the same load warm
holds ~2s. The harness warms before measuring, and the cold number lives
here so nobody rediscovers it as a production bug: a fresh deploy meeting a
traffic spike will show this shape for the first seconds per instance.

**2. Stacked bursts queue at the database gateway, gracefully.** Scenarios
run back to back (~400 requests inside a minute from one source) pushed
SSR p95 from 1.6s isolated to ~12s stacked — with zero errors and every
session held. The degradation mode under combined pressure is queueing, not
failure, which is the mode you want; the harness now settles between
scenarios so each property is measured independently.

**3. MCP refusals are in-band by design, and load tools must know it.** The
first version of mcp-storm asserted HTTP 429s and reported a perfectly
working limiter as broken: refusals ride inside JSON-RPC 200 envelopes
(prose for the model, `structuredContent.error` for programs). The limiter
itself was exact under 10-way concurrency: 60 admitted, refusal from #61.

**4. The waitlist limiter distinguishes a crowd from a flood.** 100 distinct
addresses all admitted while a single address flooding got 429s from its
sixth request — per-IP keying doing precisely its job under concurrency.

**5. Ingest idempotence holds under concurrent replay.** Thirty concurrent
deliveries of one payload stored one announcement: the content-hash upsert
path is safe against the retry storms the extension can produce.

## OPERATOR NOTES

- The suite refuses to run without a reachable server, provisions its own
  Pro test account through the real admission path (allowlist trigger), and
  cleans up in a `finally`, pass or fail.
- Simulated client addresses use documentation ranges via `x-forwarded-for`,
  which local `next start` trusts. Vercel overwrites that header, so the
  flooder scenario is only meaningful locally — which is fine, because the
  limiter code path is identical.
- Costs per full run are a few cents (MCP calls hit real inference within
  the account's own caps). Spend guards remain active during the lab; that
  is part of what is being tested.
- Pre-launch: run on a stable network, expect all green, and treat any 5xx
  as a stop-ship until explained.
