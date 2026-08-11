# Retrieval evals

```bash
pnpm eval:all              # metrics self-check, router cases, then the full run
pnpm eval                  # score against the real corpus, compare to baseline
pnpm eval --update         # accept this run as the new baseline
pnpm eval --only=econ-mrs  # one question, with the full stage trace
pnpm eval --verbose        # stage trace for every failure
```

`pnpm eval` exits non-zero on a regression, so it works as a pre-deploy gate.
Run it before any change to `intent.ts`, `rank.ts`, `retrieval.ts`, `rerank.ts`,
`chunk.ts`, or `contextualize.ts`.

## What is here

| file | |
|---|---|
| `qrels.json` | 35 questions with hand-marked relevant sources |
| `run.mts` | runner, scoring, stage attribution, baseline gate |
| `metrics.ts` | nDCG, recall, MRR, P@k |
| `metrics.test.mts` | hand-computed checks on the metrics themselves |
| `router.test.mts` | 26 routing cases, offline and instant |
| `baseline.json` | the committed reference run |

## Read this before trusting a low score

The first run reported six weak questions. **All six were labelling failures,
not retrieval failures.** Retrieval was returning better answers than the gold
said existed.

- `stat-lasso-vs-ridge` scored 0.14. It had returned the two slides literally
  titled *"Ridge vs. Lasso: Geometry"* and *"Ridge vs. Lasso — Practical
  Guidance"*. The gold marked page 39, a table of test-MSE numbers, as the
  only grade-3 answer, so the two best passages in the corpus counted as noise.
- `stat-glm` returned *"The Three Components of a GLM"*, the definition. The
  gold marked the page that motivates GLMs instead.
- `econ-midterm1-practice` returned real past Midterm 1 papers for "give me
  practice problems for midterm 1". None of them were judged at all.

The cause was the labelling method. Finding gold by searching for the query's
own words favours pages that **mention** a term over pages that **teach** it,
and a summary slide mentions everything. That is the same failure mode the
ranker is accused of, committed by the person writing the answer key.

Two consequences:

**Diagnose a low score by reading the passages, not by tuning the ranker.**
Every one of those six would have been "fixed" by making retrieval prefer
mention-heavy pages, which would have made the product worse while the number
went up.

**A high recall with a low nDCG usually means the labels are too narrow.** The
right document came back; the disagreement is about which page of it counts.
Check that the judged page really is the better answer before believing it.

## The three rules this depends on

**1. Labels never come from the ranker.** Every gold passage was found by
literal text search over the chunks table, the way a person would Ctrl-F the
PDF. Labels derived from the system under test grade it against its own
opinion, and always look excellent.

Finding candidates that way is fine. **Grading them requires reading them**,
and grading on what a page teaches rather than on which words it contains. The
six corrections above are all cases where the first pass skipped that step.

**2. Judgments are matched by title and page, not chunk id.** Chunk ids change
whenever the chunker changes, which is exactly when the eval matters most.
Title and page survive re-chunking, and are what a citation shows a student.

**3. Scoring happens at artifact granularity.** Retrieval returns chunks; the
judgments are about sources. Scoring chunks directly against source-level
judgments produced nDCG of 2.29, because six chunks of the same correct lecture
each collected that lecture's full gain while the ideal ranking counted it
once. `collapseByArtifact` fixes the unit. `metrics.test.mts` pins it.

## Reading the output

`nDCG` and `recall` answer different questions, and the pair is the diagnosis:

- **high recall, low nDCG** means the right document came back but the wrong
  pages of it. `stat-lasso-vs-ridge` scores recall 1.00 and nDCG 0.14: it
  finds the regularization lecture and returns the ridge derivation instead of
  the comparison table on page 39.
- **low recall** means the source never surfaced. The runner then prints which
  stage lost it, for example `gold reached rank 14 then was dropped by dedup`
  versus `gold never entered the candidate set`. The first is a ranking bug,
  the second is an indexing or embedding one.

## Tolerances, and why they differ

The ranking metrics run through an LLM reranker. Measured across three
identical runs with no code change:

| | nDCG | recall | P@3 |
|---|---|---|---|
| unseeded | 0.018 | **0.034** | 0.012 |
| `seed: 7` | 0.003 | 0.017 | 0.023 |

The seed was worth adding and did not make anything deterministic. The gate
allows **0.03** on ranking metrics: tighter fails on noise, and a gate that
cries wolf gets switched off.

Routing metrics come from `classifyQuery`, which is regular expressions over
the query string and nothing else. They are exactly reproducible, so their
tolerance is **0**.

That split does real work. A deliberately reverted router fix moved mean nDCG
by only -0.0028 and would have passed on ranking metrics alone; the exact
tolerance and the per-question flip check caught it and named the query.

## Per-question flips

A flat mean can hide one question breaking while another improves. The gate
separately fails when any question goes from finding its gold source to
finding nothing, from correctly-empty to returning noise, or from correctly
routed to misrouted.

## What the numbers do not say

**P@3 around 0.48 is not a 52% error rate.** The judgments are sparse: they
list what was verified, not everything relevant. An unjudged result counts as
irrelevant, so precision is a lower bound. Watch it for movement, not level.

**The corpus is one student's two courses.** Good scores here mean the
pipeline works on 3,900 chunks of economics and statistics. They are not
evidence about a chemistry course with scanned handwritten notes.

**Six questions are unscored by design.** Three out-of-scope and three
structured questions have no gold ranking to judge; they are pass/fail on
whether retrieval correctly returns nothing. Folding a forced 0 or 1 into the
means would drown the signal from the questions that do have gold.

## Adding a question

1. Find candidate passages by searching the chunk text directly. Do not run the
   ranker and copy what it returns.
2. **Read them.** Grade on what the page teaches, not on whether it contains
   the query's words. A recap slide mentions every topic in the lecture and
   answers none of them.
3. Add an entry to `qrels.json` with grades 3/2/1 and a `why` for anything
   above 1. When the acceptable answers are an open class, such as "any past
   Midterm 1 paper", use `relevantPatterns` instead of listing forty files that
   will go stale on the next sync.
4. Run `pnpm eval --only=<id>` and read the stage trace. If it returns
   something you did not judge, decide whether that is noise or a gap in your
   answer key before assuming the former.
5. `pnpm eval --update` once the result is understood, and commit the baseline
   alongside the change that caused it.

The runner refuses to score if any judgment names an artifact or course that
is not in the corpus. A mistyped title silently matches nothing, scores the
question zero, and reads as a retrieval failure.

## Cost

About $0.0002 per query, all of it the reranker, so a full 35-question run is
under a cent. Cheap enough to run on every change.

## Integration evals

Two suites here need a database rather than a fixture, so they are deliberately
outside `eval:ci`. They are not slower or flakier; they test properties that
have no offline shape at all.

```bash
pnpm eval:rate-limit   # durable limiting, including under concurrency
pnpm eval:spend        # spend ceilings and the kill switch
pnpm eval:maintenance  # what the daily jobs delete, and what they must not
```

All three are hermetic: they create their own bucket keys, account, rows and
storage objects, and delete everything in a `finally`.

**Why they cannot be offline.** The rate limiter's whole purpose is to hold
when there is more than one of you, and an in-memory counter passes every test
you can write about its own arithmetic while failing that. So the check that
matters is sixty concurrent calls against a limit of ten, asserting both that
exactly ten are allowed *and* that the stored count is exactly sixty: the first
number proves the ceiling, the second proves no increment was lost, and only
the second one distinguishes an atomic upsert from the select-then-update that
looks identical until traffic overlaps.

The spend suite is the same argument. `usage_costs` was correct from the day it
was added and refused nothing, so a test that only checks the accounting would
have passed throughout the entire period the bill was unbounded. These charge
fake money and assert that Syla says no.

The maintenance suite is the inverse. Those jobs run unattended, on a schedule,
against production, and delete rows and files, so almost everything it asserts
is what they must **not** touch: the live pairing code, the rate-limit bucket
somebody is being counted against right now, and the young orphaned object that
is really a lecture PDF still in flight between its signed upload URL and
`/api/artifacts/process`. A sweep that deletes that is a student losing their
slides mid-sync.

Run both before a release. `preflight` covers the rest, and its stage 0 asserts
the durable limiter is actually installed, because both of these systems fail
open by design and a deployment whose migration never ran looks perfectly
healthy while having no ceiling at all.
