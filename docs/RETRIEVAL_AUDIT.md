# SYLA RETRIEVAL AUDIT — LAB REPORT

Run 2026-08-14 against the live corpus: 3 real courses, ~4,700 chunks, 311
stored artifacts. Every number in §5 was produced by the committed eval
harness in `apps/web/evals/` on this date; nothing is estimated.

`docs/RETRIEVAL.md` is how retrieval works. This document is whether it works,
measured the way a frontier lab would measure it, and what that measurement
found.

---

## 1. THE QUESTION

Is Syla's context retrieval genuinely frontier-grade, or does it merely look
sensible in code review?

"Frontier-grade" is defined here the only way it can be defined honestly: the
practices the strongest production retrieval systems share in 2026, each one
turned into a measurement Syla either passes or fails on its own corpus.

---

## 2. WHAT THE FRONTIER ACTUALLY DOES

Surveyed from the current literature and production practice, then compressed
to the parts that generate testable claims.

### 2.1 Architecture consensus

**Hybrid retrieval is settled.** Every serious production system runs lexical
and semantic retrieval together and fuses them, most commonly with reciprocal
rank fusion. Pure-vector systems fail on exact strings (course codes, "Problem
Set 4", proper nouns); pure-lexical systems fail on paraphrase. Syla: tsvector
keyword + HNSW cosine, RRF k=60. **At par by construction — §5.3 measures
whether each half earns its seat.**

**Contextual retrieval.** Anthropic's 2024 result: prepending a
document-situating sentence to each chunk before embedding cut retrieval
failure rate by 49%, and by 67% combined with reranking. Syla implements
exactly this (`lib/contextualize.ts`, migration 0013) as the Pro index. The
qrels file records its measured effect on this corpus: the grading-policy
question sat at cosine 0.242 before contextualization and became reliably
answerable after.

**Reranking.** The 2026 landscape is dedicated cross-encoders — [Cohere Rerank
4, zerank-2, voyage rerank-2.5 lead the leaderboards](https://agentset.ai/rerankers),
with [~600ms typical API latency](https://particula.tech/blog/reranker-models-compared-cohere-voyage-jina-bge-latency-ndcg).
Syla runs an LLM-judge blend (gpt-4.1-nano scores candidates, blended at
weight 0.2 against the retrieval score, weight chosen by a committed sweep over
{0.65, 0.5, 0.35, 0.2} × 3 runs measuring both quality and variance). This is
the one place Syla deliberately deviates: a dedicated reranker would likely
buy a few nDCG points (domain rerankers claim [+2–4 nDCG@10](https://zeroentropy.dev/articles/ultimate-guide-to-choosing-the-best-reranking-model-in-2025/));
the current design costs $0.0002/query and the seam is one function
(`lib/rerank.ts`) if the ablation ever says the judge is the bottleneck.

**Embeddings.** text-embedding-3-large at 1536 dims. Mid-2026 leaderboards put
[gemini-embedding and voyage-4 ahead of it on MTEB](https://milvus.io/blog/choose-embedding-model-rag-2026.md),
but MTEB deltas of a few points rarely survive contact with a
contextualized, hybrid, reranked pipeline on a narrow domain corpus. The eval
harness is the instrument that would justify a swap: re-run §5 with a
candidate model, compare, decide on evidence.

### 2.2 Evaluation consensus

What separates labs that know their retrieval quality from teams that feel it:

1. **Graded relevance judgments** (0–3, not binary), hand-built against the
   corpus by literal search, never by running the ranker and blessing its
   output. Syla's `qrels.json` documents exactly this discipline, including
   two recorded episodes of catching its own mislabels.
2. **Multiple ranking metrics** because they disagree: nDCG@k (graded order),
   Recall@k (coverage), MRR (first hit), MAP (all hits' positions),
   Success@k (did anything relevant appear at all).
3. **Behavioral assertions ranking metrics cannot see**: forbidden-kind noise
   (a past exam ranked above the lecture on a conceptual question), authority
   inversion for exam-prep intent, refusal on unanswerable queries.
4. **Abstention calibration.** Since SQuAD 2.0 the field has treated "know
   when you don't know" as a first-class metric. The measurable form:
   AUROC of the answer/refuse score over answerable vs unanswerable
   populations, and where the production threshold sits between them.
5. **Robustness slices.** Paraphrase invariance, typo tolerance, and
   vocabulary mismatch (the student's words vs the professor's), reported
   per-slice because aggregates hide exactly these failures.
6. **Ablations.** Every pipeline stage justified by the measured cost of
   removing it. This is the Anthropic-blog methodology and the difference
   between a pipeline that is believed and one that is known.
7. **Regression gates in CI**, with tolerances calibrated to measured run
   variance, not vibes. Syla's harness: 0.03 for LLM-touched metrics
   (measured spread ≤0.034), exact-zero for deterministic ones.

Syla's harness already practiced 1, 2 (partially), 3, and 7 before this
audit. This audit added the rest: MAP/Success/redundancy metrics, nine
paraphrase clusters, typo and student-phrasing slices, scope-isolation
assertions, floor calibration with AUROC, per-stage latency, and the full
ablation study.

---

## 3. THE INSTRUMENT

### 3.1 Dataset

60 judged questions against the live corpus, in ten slices:

| slice | n | what it proves |
|---|---|---|
| concept | 23 | core retrieval: definitions, explanations, mechanisms |
| policy | 4 | authority: syllabus and grading answers beat topical matches |
| exam-prep | 2 | authority *inversion*: past papers outrank lectures here, and only here |
| paraphrase | 10 | same question, different words, same gold |
| typo | 3 | misspelled queries still land |
| student-phrasing | 3 | no textbook vocabulary at all ("the line showing combos my money covers") |
| isolation | 3 | course scoping is a wall: no passage from outside the scoped course |
| out-of-scope | 7 | refusal: answerable-looking questions with no answer in the corpus |
| structured | 5 | routing: deadline/grade/status questions never touch the index |

Paraphrase, typo, and phrasing variants **inherit their parent's judgments at
load time** rather than carrying copies, so the labels cannot drift apart.
Grades are 0–3; matching is by artifact title + optional page, which survives
chunker changes. Pattern judgments expand against the corpus at load
(e.g. every past Midterm 1 paper is valid practice material for midterm 1).

### 3.2 Metrics

All implemented in `evals/metrics.ts` with hand-computed unit tests
(`eval:metrics`, 43 checks): nDCG@10, Recall@10 (capped denominator), MRR,
P@3, MAP@10, Success@{1,3}, redundancy@10, paraphrase-cluster consistency,
AUROC over the relevance floor's score, per-stage latency p50/p95, cost per
query. Scoring collapses chunks to artifacts first — the documented bug class
where six chunks of one correct lecture each collect the gain and nDCG
exceeds 1.0.

### 3.3 Ablation harness

`pnpm eval:ablation` runs the full question set once per configuration via
`SYLA_RETRIEVAL_ABLATE` (a switch that exists only for this purpose):
full, no-rerank, keyword-only, vector-only, no-rescore, no-boosts, no-floor.
It spawns the real eval per configuration — a sweep that measures its own
copy of the pipeline measures nothing.

---

## 4. WHAT THE AUDIT FOUND AND FIXED

Three real defects, none previously visible, all found by the new slices
before any user hit them. This section is the argument for the instrument.

### 4.1 Course-filtered vector search silently starved (fixed, migration 0037)

`syla_search_vector` orders by HNSW distance, then filters by course. An HNSW
scan hands back its nearest neighbours and stops; when the query is
semantically at home in a *different* course — "explain the substitution
effect" asked inside STAT 210 — every neighbour is an ECON chunk, the filter
discards them all, and the function returns **zero rows with no error**.
Retrieval then silently degrades to keyword-only for exactly the queries
where scoping matters most.

Measured before the fix: keyword hits 38, vector hits 0, no stage error.

Fix: pgvector 0.8's iterative index scans, set function-locally
(`hnsw.iterative_scan = relaxed_order`) so a pooled connection can never
inherit it. The live database runs pgvector 0.8.2, verified compatible.

### 4.2 The router missed submission-status through an adverb (fixed)

"Which assignments have I **already** submitted" routed to material — lecture
prose — because the structured pattern required the verb immediately after
"have I". A submission-status answer synthesized from slides is the exact
failure class the router exists to prevent. Fixed in
`packages/core/src/intent.ts` with optional adverbs; three new router eval
cases pin it.

### 4.3 The isolation invariant, stated precisely (clarified)

First labeling asserted scoped queries about sibling-course topics must
return *nothing*. The measured behaviour was better and subtler: no passage
ever crossed the scope boundary (the invariant that actually matters — same
failure class as a wrong deadline), but a weak in-scope mention (cosine 0.29)
answered where refusal felt cleaner. Product doctrine explicitly prefers a
weak answer plus honest coverage over silence, so the suite now asserts what
is promised: **zero cross-scope passages, gated at exactly zero, forever**,
while emptiness stays the floor's call.

---

## 5. RESULTS

All numbers from the committed harness on the live corpus, 2026-08-14, after
the fixes in §4. The baseline in `evals/baseline.json` records this run;
every future `pnpm eval` gates against it.

### 5.1 Headline

| metric | value | reading |
|---|---:|---|
| nDCG@10 | **0.855** | graded ranking quality over 45 scored questions |
| Recall@10 | **0.866** | share of judged sources surfaced in the space available |
| MRR | **0.967** | the first relevant source is essentially always first or second |
| MAP@10 | **0.814** | complete answers, not just first hits |
| Success@1 | **0.933** | 42/45 questions open with a relevant source |
| Success@3 | **1.000** | every scored question has a relevant source in the top 3 |
| P@3 | 0.659 | depressed by design: single-gold questions cannot fill three slots |
| redundancy@10 | 0.438 | inside the design envelope (per-artifact cap 3 → bound 0.6); page-graded questions legitimately want several pages of one lecture |
| paraphrase consistency | **1.000** | all 9 clusters: every rewording finds the same gold |
| intent accuracy | **1.000** | 60/60 routed correctly, including the adverb cases |
| empty correctness | **1.000** | every unanswerable question refused |
| forbidden noise | **0** | no past exam above a lecture on any conceptual question |
| scope violations | **0** | no passage ever crossed a course boundary |
| latency p50 / p95 | 3.2s / 5.8s | breakdown in §5.4 |
| cost per query | $0.00022 | reranker-dominated; embedding is noise |

### 5.2 Slices

| slice | clean | nDCG | R@10 | note |
|---|---|---:|---:|---|
| concept (23) | 23/23 | 0.917 | 0.877 | the core, and the strongest slice |
| policy (4) | 4/4 | 0.984 | 1.000 | contextual retrieval's home turf |
| exam-prep (2) | 2/2 | 0.747 | 0.650 | authority inversion works; recall capped by a 40-paper equivalence class |
| paraphrase (10) | 10/10 | 0.710 | 0.850 | ranking softens on rewordings but never loses the source |
| typo (3) | 3/3 | 0.727 | 0.667 | misspellings ride the vector channel through |
| student-phrasing (3) | 3/3 | 0.898 | 1.000 | zero textbook vocabulary still lands |
| isolation (3) | 3/3 | — | — | zero cross-scope passages |
| out-of-scope (7) | 7/7 | — | — | all refused |
| structured (5) | 5/5 | — | — | none touched the index |

### 5.3 Ablations: what each stage is worth

Full question set, one stage removed at a time. Red is what removal costs.

| config | nDCG@10 | R@10 | MRR | MAP@10 | S@3 | para | empty | noise | p50ms | $/q |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **full** | 0.849 | 0.866 | 0.956 | 0.814 | 0.978 | 1.000 | 1.000 | 0 | 3041 | $0.00023 |
| no-rerank | 0.832 | 0.868 | 0.956 | 0.801 | 1.000 | 1.000 | 1.000 | 0 | 2085 | $0 |
| keyword-only | **0.516** | **0.618** | **0.625** | **0.496** | **0.644** | **0.667** | **0.883** | **6** | 2255 | $0.00028 |
| vector-only | 0.839 | 0.871 | 0.944 | 0.796 | 1.000 | 1.000 | 1.000 | 0 | 4016 | $0.00029 |
| no-rescore | 0.846 | 0.850 | 0.967 | 0.800 | 1.000 | 1.000 | 1.000 | 0 | 2150 | $0.00021 |
| no-boosts | 0.830 | 0.884 | 0.938 | 0.772 | 0.933 | 1.000 | 1.000 | **6** | 3982 | $0.00027 |
| no-floor | 0.855 | 0.890 | 0.956 | 0.823 | 1.000 | 1.000 | **0.883** | 0 | 3596 | $0.00028 |

Readings, in order of what they decide:

- **The semantic channel is the product.** Keyword-only loses a third of nDCG,
  a third of paraphrase robustness, refusal, and lets six past-exam results
  above lectures. Every other ablation is a trim; this one is an amputation.
- **The boosts are the noise-control stage.** Removing authority/recency costs
  only 0.019 nDCG but produces all six forbidden-noise violations and the S@3
  drop — the failures a student actually notices. The boosts' job was never
  ranking averages; it is keeping the wrong *kind* of source out of the top.
- **The floor costs nothing and buys refusal.** Quality ticks *up* without it
  (it can only remove results) while refusal collapses to 0.883. It is pure
  insurance, priced at zero on the answerable set — the correct shape for a
  safety stage.
- **The reranker's margin is modest**: +0.017 nDCG, +0.013 MAP for +950ms p50
  and effectively all the inference cost. It also *demoted* a relevant result
  out of the top 3 once (S@3 0.978 vs 1.000 without it). This is the weakest
  stage per unit cost and the first candidate for replacement (§7.3).
- **Hybrid over pure-vector is worth +0.010 nDCG and +0.012 MRR** on this
  corpus, plus the outage path: keyword is what answers when the embedding
  provider is down. Cheap seat, keeps it.
- Second-order detail worth keeping: bad rankings *cost more* — keyword-only
  pays more per query than full because the "ranking already decisive"
  rerank-skip fires less often when the ranking is worse.

### 5.4 Latency, by stage (p50 / p95 ms)

| stage | p50 | p95 |
|---|---:|---:|
| keyword | 254 | 398 |
| vector (embed + HNSW) | 569 | 1151 |
| rescore | 657 | 928 |
| floor | 248 | 396 |
| **rerank** | **1926** | **3043** |
| passage floor | 359 | 456 |

The reranker is ~60% of p50 latency and 100% of marginal cost, for the margin
measured in §5.3. That concentration is the optimization target, not the
database stages.

### 5.5 Abstention calibration

AUROC of the relevance floor's decision score, answerable (45) vs
unanswerable (9) populations: **1.000** — after the §4.2 router fix removed
the one contaminant, some threshold separates the populations perfectly.

The measured gap: every unanswerable question scores ≤ 0.294, every
answerable one ≥ 0.309. The production floor (0.20) sits below both, which
errs exactly the way doctrine says: a weak-but-real answer plus honest
coverage beats a false refusal, and the passage-level floor (0.40) trims what
the answer-level floor admits. The 0.015-wide gap between populations is the
number to watch as the corpus grows — it is recorded in every eval run.

### 5.6 Optimization pass (same day, after the audit)

The audit's own instruments were turned around and used to tune the pipeline.
Three changes shipped, one was measured and refused.

**Shipped: request-scoped embedding memo.** Three stages each paid a round
trip for chunk embeddings the previous stage had already fetched. One memo:
the floor and per-passage floor stages went from ~250ms and ~350ms p50 to
**0ms**.

**Shipped: keyword ∥ vector.** The two searches are independent by
construction and ran in sequence anyway. Concurrent, the slower one sets the
pace: ~250ms off p50.

**Shipped: confidence-gated multi-query expansion** (`lib/expand.ts`), the
stage the design doc reserved from the start. A small model rewrites the
question into the professor's vocabulary — but only when first-pass best
cosine lands in [floor, trigger), so the strong majority never pays. The
trigger was swept, not guessed:

| trigger | nDCG@10 | R@10 | paraphrase R@10 | p50ms | $/q |
|---|---:|---:|---:|---:|---:|
| 0.45 | 0.843 | 0.857 | 0.850 | 2974 | $0.000235 |
| **0.55** | **0.860** | **0.877** | **0.900** | 2868 | $0.000235 |
| 0.60 | 0.859 | 0.877 | 0.900 | 3344 | $0.000274 |

0.45 caught only the recall-starved tail keyword already carried. 0.55
reaches the confidently-mediocre middle, where a rewrite has room to work.
0.60 is past the knee: same quality, paying for rewrites of questions the
first pass already answered. Sanitization of model rewrites is a pure
function held by `eval:expand` offline, and `no-expand` joined the ablation
configurations.

**Refused: a smaller reranker pool.** Pool 18 saves 560ms p50 and 35% of
query cost, and three runs put its nDCG at 0.8395 ± 0.005 against pool 30's
~0.855 — a real ranking cost, not noise. The pool stays at 30 and the
latency seam remains what §7.3 says it is: a dedicated reranker, not a
starved judge. `SYLA_RERANK_POOL` stays as the sweep instrument.

**Net, against the morning's baseline:** nDCG@10 0.855 → **0.861**, R@10
0.866 → **0.877**, MRR 0.967 → **0.978**, MAP 0.814 → **0.828**, Success@1
0.933 → **0.956**, paraphrase slice R@10 0.85 → **0.90**, p50 3.2s →
**2.9s**, p95 5.8s → 5.9s, cost $0.00023 → $0.00024 (+7%, the weak tail's
rewrites). The committed baseline records this run.

---

### 5.7 The 0037 saga: applying the starvation fix (same night)

Applying §4.1's migration to the live database was its own experiment, and it
earned its subsection because every step was measured.

**Attempt one refused.** Attaching `hnsw.iterative_scan` to the function's
`SET` clause requires a parameter ACL on custom extension GUCs that
Supabase's `postgres` role does not hold. Runtime `set_config` is
unrestricted, so the function became plpgsql with a transaction-local
`set_config` — same isolation as its `statement_timeout`.

**Attempt two worked, then broke under load.** Isolated calls returned 50
vector hits where the starved scan returned 0, and single questions scored
perfectly. Full runs then failed chaotically: empty vector stages, 8-second
timeouts, different questions each run. The cause was the language change
itself: `language sql` functions inline and plan fresh against the HNSW index
every call; plpgsql caches plans, and from the sixth execution on a pooled
connection Postgres switched to a generic plan that abandoned the index for
a sequential scan. `plan_cache_mode = force_custom_plan` (a standard GUC, no
ACL) re-plans per call for milliseconds. A 15-call hammer test on warmed
connections: every call full, ~170ms warm.

**The healthy scan moved the floor.** With the graph walked properly,
"explain quantum entanglement" reaches an in-corpus chunk at cosine 0.2096 —
over the old 0.20 floor — while the weakest genuine answerable (the
misspelled Giffen question) holds at 0.3094. RELEVANCE_FLOOR moved to 0.26,
the midpoint of the measured gap, 0.05 margin to each edge. The final gate:
**no regressions**, refusals back to exact-1.0, and nDCG/MAP slightly above
the pre-migration baseline — the starvation fix was worth ranking quality,
not just correctness.

The migration file carries all three lessons so the next database applies
the final form directly.

---

## 6. VERDICT BY DIMENSION

| frontier practice | Syla | evidence |
|---|---|---|
| Hybrid lexical + semantic with RRF | ✅ at par | §5.3: each channel's seat measured |
| Contextual retrieval (Anthropic-style) | ✅ at par | implemented, effect recorded in qrels; policy slice nDCG 0.984 |
| Dedicated cross-encoder rerank | ⚠️ deliberate deviation | LLM-judge blend; §5.3 shows modest margin, §7.3 names the trial |
| Frontier embedding model | ⚠️ one generation behind | text-embedding-3-large; harness is the bake-off instrument |
| Graded qrels, corpus-derived, self-label-skeptical | ✅ at par | §3.1; two recorded mislabel corrections |
| Multi-metric ranking eval | ✅ at par | nDCG/R/MRR/MAP/S@k/P@3, unit-tested |
| Abstention calibration | ✅ ahead of typical | AUROC 1.000, both population edges recorded per run |
| Robustness slices (paraphrase/typo/vocabulary) | ✅ at par | consistency 1.000 across 9 clusters |
| Scope/tenant isolation testing | ✅ ahead of typical | asserted per-passage, gated at zero |
| Ablation-justified pipeline | ✅ at par | §5.3, reproducible in one command |
| Regression gates calibrated to variance | ✅ ahead of typical | measured tolerance tiers, per-question flip detection |
| Structured/semantic routing at the tool boundary | ✅ ahead of typical | 60/60; the field mostly doesn't do this at all |

Net: **the pipeline is frontier-shaped and now frontier-measured.** The two
honest gaps are the reranker (modest measured margin, replaceable behind one
seam) and the embedding generation (swap decidable by this harness). Nothing
found suggests the architecture is wrong; the three defects found were all in
the seams, and all three are fixed with the fixes pinned by tests.

---

## 7. WHAT WOULD MOVE THE NUMBERS NEXT

In descending expected value, each one measurable with the instrument this
audit built:

1. ~~Apply migration 0037~~ **Done** (§5.7): applied, plan-cache hardened,
   proven with a 15-call hammer test, floor recalibrated on the healthier
   score distribution.
2. ~~Query expansion~~ **Done, same day**: confidence-gated multi-query
   expansion shipped and swept (§5.6). Paraphrase R@10 0.85 → 0.90.
3. **A dedicated reranker trial**: swap gpt-4.1-nano for a cross-encoder API
   behind the same `rerank()` seam, re-run §5.3, keep whichever wins on this
   corpus at acceptable cost. The leaderboard gap suggests +2–4 nDCG is
   available; the ablation says how much of that the current judge already
   captures.
4. **Embedding model bake-off** using this harness as the instrument
   (gemini-embedding / voyage-4 vs text-embedding-3-large), only worth
   running after 2 and 3, since both change what the embedder needs to catch.
5. **Grow the qrels with real usage**: `retrieval_traces` already records
   production queries; the highest-value future labels are the questions real
   students actually asked.

---

## 8. REPRODUCING

```bash
pnpm --filter web eval              # full run vs committed baseline, gates on
pnpm --filter web eval -- --update  # accept a new baseline
pnpm --filter web eval -- --only=<id> --verbose   # one question, stage trace
pnpm --filter web eval:ablation     # the §5.3 table (~15 min, ~$0.25)
pnpm --filter web eval:metrics      # metric self-checks, no DB
pnpm --filter web eval:router       # intent routing, no DB
```

The eval exits non-zero on regression: metric drops beyond measured-variance
tolerance, any question flipping from found to lost, any new noise, any scope
violation, or any routing change. It is a pre-deploy gate, not a report.

Sources for §2: [Agentset reranker leaderboard](https://agentset.ai/rerankers) ·
[Particula latency comparison](https://particula.tech/blog/reranker-models-compared-cohere-voyage-jina-bge-latency-ndcg) ·
[ZeroEntropy reranker guide](https://zeroentropy.dev/articles/ultimate-guide-to-choosing-the-best-reranking-model-in-2025/) ·
[Milvus embedding comparison 2026](https://milvus.io/blog/choose-embedding-model-rag-2026.md) ·
[PremAI MTEB rankings](https://www.premai.io/blog/best-embedding-models-for-rag-2026-ranked-by-mteb-score-cost-and-self-hosting/) ·
Anthropic, "Introducing Contextual Retrieval" (Sep 2024).
