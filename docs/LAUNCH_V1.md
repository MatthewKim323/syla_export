# SYLA V1 LAUNCH

Last updated: August 5, 2026

## Release scope

Syla v1 connects selected Canvas courses to ChatGPT. It synchronizes academic
material, detects meaningful changes, retrieves source-grounded context, and
lets students inspect and control what is connected.

Public v1 does not promise Claude, Gmail, Google Drive, Google Calendar, or
generated lecture notes. Experimental code for later releases may remain
behind the product surface.

## Automated release checklist

- [x] Canonical origin is `https://usesyla.app`
- [x] Support contact is `founder@usesyla.app`
- [x] Canvas extension uses the canonical production origin
- [x] ChatGPT OAuth and MCP routes are implemented
- [x] Three auto-renewing Stripe prices are mapped server-side
- [x] Signed, idempotent Stripe subscription webhooks are implemented
- [x] Terms, privacy, and refund policies are public
- [x] Production health endpoint and scheduled GitHub smoke test exist
- [x] CI runs lint, typecheck, deterministic evals, and production build
- [x] Google Workspace MX, SPF, and monitoring-mode DMARC are live
- [x] Live Stripe customer portal configuration exists and its ID is in Vercel
- [x] Final production build passes all automated checks
- [x] Final production deployment passes the 45-check preflight and public smoke test
- [x] Release commit is pushed to the remote repository

## Human launch gates

These require accounts or marketplace review and cannot be completed by CI.

- [ ] Complete the full browser walkthrough in `docs/PREFLIGHT.md`
- [ ] Complete one Stripe live-mode purchase with a real card, then refund it
- [ ] Confirm cancellation and plan switching in the live customer portal
- [ ] Submit the extension using `docs/CHROME_STORE.md`
- [ ] Submit and verify the ChatGPT app or connector listing
- [ ] Generate the Gmail DKIM key in Google Admin and publish it in Vercel DNS
- [ ] Have the Terms, Privacy Policy, and Refund Policy reviewed for the actual
      business entity and launch jurisdictions
- [ ] Invite five students from at least two Canvas schools

## Five-student pilot

For every student, record only operational outcomes, not course content.

- [ ] Account created without founder help
- [ ] Extension installed and Canvas courses selected
- [ ] First sync completed
- [ ] ChatGPT connected
- [ ] First source-grounded answer received
- [ ] A real change or deadline was surfaced correctly
- [ ] Billing or cancellation flow tested by at least one pilot user

Go only if all five can reach a first grounded answer and there are no wrong
deadlines, cross-account data leaks, stuck syncs, or charges without a working
cancellation path.

## Operations

- Public health: `GET https://usesyla.app/api/health`
- Internal diagnostics: `/health`
- Spend, per account and in total: `/ops`
- Production smoke: `.github/workflows/production-smoke.yml`
- Server release checks: `apps/web/preflight/run.mts`
- Retrieval quality: `pnpm --filter web eval:all`
- Spend and limit controls: `pnpm --filter web eval:spend`, `eval:rate-limit`
- Maintenance jobs: `pnpm --filter web eval:maintenance`
- Stripe webhook delivery: Stripe Dashboard, Developers, Webhooks
- Customer support: `founder@usesyla.app`

## When a student reports a problem

Ask them for the **request id**. Every failed request returns one:

```json
{ "error": "ingest_failed", "requestId": "9f2c41aa" }
```

Search the Vercel logs for that id and the exact failure is one line, with the
stack, the route, the account, and a stable `code`. Logs are structured JSON on
fixed keys, so `code:"embed_failed"` is a filter rather than a grep over prose.
If `SENTRY_DSN` is set the same events are there too, grouped by `code`.

Responses never carry the underlying error in production. That is deliberate:
raw Postgres text names columns and constraints, and a caller has no use for it.
The one exception is a file that failed to parse, where the message describes
the student's own document and is worth showing them.

## Daily maintenance

`/api/cron/daily` runs at 09:17 UTC, scheduled in `vercel.json` and
authenticated by `CRON_SECRET`. It refuses everything if that variable is
missing, so an unconfigured deployment runs no maintenance rather than running
it unguarded. Three jobs, each independent so one failure cannot stop the rest:

| job | what it fixes |
|---|---|
| Billing reconciliation | Entitlement only moves when a webhook succeeds. Once Stripe exhausts its retries an account is silently on the wrong tier forever. |
| Prune expired | Authorization codes, access tokens, pairing codes and spent rate-limit buckets were checked for expiry and then kept indefinitely. |
| Orphaned objects | Bytes uploaded through a signed URL whose `/process` call never arrived, which nothing references and we still pay for. |

Run it by hand with `curl -H "Authorization: Bearer $CRON_SECRET"`. The response
says what every job did, including whether it hit its per-run bound, so a run
that quietly stopped covering everything is visible rather than merely green.

**A billing correction is not good news.** Each one is reported as
`billing_drift_corrected` and means a webhook was lost. One is noise; a pattern
means something is wrong with delivery, and Stripe's dashboard has the failures.

## Opening and closing signups

The door is a single database row, not an environment variable, because the
moment you want it is the moment a redeploy is the last thing you want to wait
for.

```sql
-- open
update service_settings set signups_open = true,  updated_at = now();
-- close
update service_settings set signups_open = false, updated_at = now();
```

Takes effect on the very next signup. Four rules, all covered by
`pnpm --filter web eval:signups`:

- an explicit `access_status = 'denied'` outranks everything, open or closed
- `allowed_emails` still admits while the door is shut, so invites keep working
- open signups admit everybody else
- **closing never evicts anyone already inside.** A control that also cut off
  existing students is one nobody would dare use

Enforced by the `enforce_user_allowlist` trigger, so no route and no future
endpoint can route around it.

## Unit economics

Measured on the live corpus, 12 August 2026. `packages/core/src/plans.ts`
carries the figures and `pnpm --filter web eval:economics` asserts the rules.

```
per chunk    20.6 KB   (1.8 heap + 9.0 vector + 9.7 HNSW index)
embedding    $0.048 per 1,000 chunks
one question $0.00048  (the reranker; the query embedding is negligible)
files        median 0.25 MB   p99 2.28 MB   max 7.3 MB   none above 10 MB
```

**Two budgets, not one.** Indexing happens once per course, is front-loaded,
and is already bounded by `maxArtifactsPerCourse`. Querying recurs every month
for as long as somebody subscribes and is bounded by nothing structural. One
number cannot govern both: it has to be large enough to index a whole term,
which then permits that much *querying* every month forever.

That single mistake is what put Pro at a 12% gross margin.

|  | index once | per month | questions/month |
|---|---|---|---|
| Free | $0.06 worst, $0.036 real | $0.15 worst, $0.05 real | ~310 |
| Pro | $2.03 worst, $0.18 real | $1.10 worst, $0.06 real | ~2,080 |

**Pro margin: 61% (1 month) to 74% (4 months) at the absolute ceiling, 97-98%
realistic. Break-even is 0.63% of free accounts.**

### Three conclusions worth keeping

**Storage is not the expensive part.** At roughly $0.125/GB a whole student
semester costs about 2.5 cents a month to hold. Starving the free tier's index
to save storage costs the conversion and saves nothing, which is why free
indexes 150 artifacts rather than 60. The wall is `activeCourses: 1`.

**Books are not teaching material.** Nothing above 150 pages is indexed, on any
tier, because it is a quality rule rather than something you buy. The corpus
draws the line for you: the largest real lecture is 63 pages and the smallest
textbook 284, with nothing in between. Two textbooks were 721 chunks, 15.3% of
the entire index, from 2 files out of 311 — and 405 pages of a regression
textbook were competing with the professor's own slides on every search.
Excluding them makes answers better *and* cheaper. They are catalogued, not
deleted, so an assistant can still say the course has them.

**Pro's ceiling lost money twice before this was measured.** First at $8.00
against a $7.99 price, which ignored holding costs entirely. Then at $7.00,
which was positive and still only 12%. Both were found by making the cost model
executable rather than by an invoice, and the eval now asserts the recurring
margin stays above half the price so the next cap change fails immediately.

## Spend controls

Three ceilings, and one switch to stop everything.

| control | where | default |
|---|---|---|
| Per-account monthly cap | `monthlySpendCapUsd` in `packages/core/src/plans.ts` | free $1, Pro $8, Plus $15 |
| Global daily cap | `SYLA_GLOBAL_DAILY_CAP_USD` | $50 |
| Kill switch | `SYLA_DISABLE_PAID_INFERENCE=1` | off |

Per-account caps are set to the revenue the tier produces, so the worst a
single account can do is cost what it paid. Realistic usage is far below them:
a two-course corpus is about $0.34 to ingest, once, and $0.0002 a question.

**If the bill is running.** Set `SYLA_DISABLE_PAID_INFERENCE=1` in Vercel and
redeploy. This is faster than rotating the OpenAI key and, unlike rotating it,
leaves nothing to repair afterwards. The product degrades rather than breaking:
search keeps answering from keyword retrieval over the same corpus, reranking
and contextual retrieval switch off, and indexing pauses. `/ops` shows a banner
whenever it is engaged, so it cannot be left on by accident.

Both the limiter and the spend guard **fail open** if the database cannot
answer them. That is deliberate at runtime and dangerous at release, so
`preflight` stage 0 asserts the durable limiter is installed: a deployment
whose migration never ran looks completely healthy and has no ceiling at all.

Set a hard monthly budget cap in the OpenAI dashboard as well. It is the only
control here that does not depend on Syla's own code being right.

GitHub sends workflow failure notifications to repository watchers. Before a
broader launch, add an error tracker with client and server source maps plus an
external uptime monitor that pages the founder.

## Rollback

0. If the incident is cost rather than correctness, set
   `SYLA_DISABLE_PAID_INFERENCE=1` first. It stops the bleeding in one deploy
   and leaves the product usable, which buys time to diagnose properly instead
   of rolling back under pressure.
1. In Vercel, promote the previous healthy deployment.
2. If billing is implicated, deactivate checkout access before changing Stripe
   products or prices. Do not delete prices used by existing subscriptions.
3. Disable the affected Stripe webhook endpoint only if it is causing harmful
   writes. Re-enable it and replay failed events after the fix.
4. If course data isolation is in doubt, take MCP and ingestion routes offline
   until the cause is understood.
5. Record the incident, affected accounts, remediation, and verification.

## Definition of launched

V1 is launched when the automated checklist is green, the four marketplace and
policy gates are complete, the five-student pilot passes, and the exact source
deployed to production is committed and pushed.
