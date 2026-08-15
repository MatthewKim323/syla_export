# SYLA RETRIEVAL DESIGN

Adapted from gbrain's retrieval stack, which is the best-working reference we
have. This document records what we are copying, what we are changing for the
academic domain, and what we are adding that gbrain does not have.

Read `docs/PLAN.md` first for the surrounding architecture.

This document is the design. `docs/RETRIEVAL_AUDIT.md` is the measurement: a
full lab audit of this pipeline against 2026 frontier practice — headline
metrics, robustness slices, abstention calibration, per-stage latency, and an
ablation study proving what each stage below is worth. Read it before changing
anything here; the ablation table is the cost of being wrong about a stage.

---

## 0. THE ONE RULE THAT MATTERS MOST

**Deadline, grade, and status questions must never be answered by semantic
search.**

"When is Problem Set 4 due" has a correct answer sitting in a row of the
`assignments` table. Answering it from a vector search over lecture PDFs
produces a confident, plausible, wrong date, and a student who misses a deadline
because of Syla never comes back.

So the first stage of retrieval is not retrieval. It is a router.

```
question
   │
   ├── structured intent  ──→ SQL over assignments / announcements / events
   │                          (deadlines, grades, status, "what changed")
   │
   ├── material intent    ──→ hybrid search over chunks
   │                          (concepts, explanations, "where did she cover X")
   │
   └── mixed intent       ──→ both, assembled with the structured half first
                              ("what's on the midterm and explain topic 3")
```

gbrain arrived at the same conclusion from the other direction: its `query` tool
description actively redirects certain questions away from semantic search
toward purpose-built ops. We enforce it one layer earlier, in the tool boundary
itself, by exposing `get_upcoming_assignments` and `search_course_materials` as
separate MCP tools rather than one smart `ask` tool. The model picks the tool;
the tool cannot answer the wrong kind of question.

---

## 1. PIPELINE

For material intent, the stages in execution order:

```
1.  resolve scope          course_id / semester / all, from the tool call
2.  classify query         intent axes: recency, authority, detail
3.  keyword search         weighted tsvector, always runs, never skipped
4.  embed query            keyword and vector run concurrently
5.  vector search          HNSW cosine, two-stage CTE, iterative scan (0037)
6.  RRF fusion             k = 60
7.  cosine re-score        0.7 * normalized_rrf + 0.3 * true_cosine
8.  authority boost        by artifact kind
9.  recency boost          per-kind hyperbolic decay
9b. expand (weak only)   best cosine in [0.20, 0.55): a small model rewrites
                         the question into the professor's vocabulary, extra
                         vector passes fuse in, re-scored against the ORIGINAL
                         query embedding. The strong majority never pays.
10. rerank                 cross-encoder over top ~40   [the piece gbrain lacks]
11. dedup                  4 layers, ending with the syllabus guarantee
12. assemble citations     every passage carries a resolvable source
13. attach coverage        what Syla has, and when it last synced
```

Steps 3 through 9 are close to a direct port. Steps 1, 10, 12, and 13 are ours.

**Keyword search runs before and independent of embeddings.** This is a real
robustness property, not a formality: a course that finished ingesting but not
embedding still answers questions, and an embedding provider outage degrades
quality instead of causing an error. Every boost stage is individually wrapped so
a missing table or a transient failure reorders results rather than failing the
request.

---

## 1b. WHAT GETS INDEXED

PDFs and Office documents by mime, and course text by filename: .Rmd, .qmd,
.md, .R, .py, .ipynb (reduced to its cells, outputs dropped), .tex, .sql,
plain text. Canvas serves the second group as application/octet-stream, so a
mime allowlist alone refused exactly the files a lab course lives in — the
rule that made "Lab 1-4" findable is `TEXTUAL_FILE_PATTERN` in
packages/core/src/plans.ts, with its own 2MB ceiling so a dump admitted by
name cannot bury a course.

Datasets stay out of the index on the measured retrieval-quality rule, and
assignment-family documents are meant to be read WHOLE: `get_assignment`
ranks the course file most likely to be the homework first, and `fetch`
returns entire documents, so a model helping with Homework 1 reads hw1.Rmd
end to end instead of retrieving fragments of it.

Parsed PDFs additionally get every page stored as a rendered PNG, served on
demand by the `view_page` tool, so a passage that says "as shown in the
figure" can end with the model looking at the figure. Rendered in the
student's own browser, resumable, bounded by the same 150-page cap as
indexing: docs/PAGES.md.

---

## 2. CHUNKING

Target 300 words, 50-word overlap, recursive delimiter splitting at paragraph →
line → sentence → clause → word, greedy merge up to 450 words, sentence-aware
overlap that starts after a sentence boundary rather than mid-clause.

Two academic-specific rules on top:

**Never chunk across a page boundary.** A chunk that spans slides 17 and 18
cannot be cited as either. Citability outranks chunk-size uniformity, so a short
slide becomes a short chunk.

**Every chunk carries a breadcrumb header, prepended before embedding:**

```
[ECON 101] Lecture 7 - Elasticity  p18  (Price Elasticity of Demand)

A good is elastic when the percentage change in quantity demanded...
```

This is the cheapest available approximation of contextual retrieval. The header
lands in the embedding and in weight-A of the tsvector, so a query like "elasticity
lecture" matches the header even when the body never repeats the word. gbrain does
exactly this for code chunks (`[TypeScript] src/foo.ts:10-40 function bar`) and it
is one of the highest-leverage lines in its chunker.

A semantic chunker (embed each sentence, find topic boundaries via the local
minima of the smoothed similarity derivative) is the right long-term answer for
lecture transcripts, where topic shifts matter more than paragraph breaks. It
costs one embedding per sentence, so it is deferred until transcripts exist.

---

## 3. THE TWO-STAGE VECTOR QUERY

Non-negotiable. Folding a boost multiplier into the `ORDER BY` that the vector
index serves forces a sequential scan over every chunk, turning a 10ms query into
a multi-second one. Boost in the outer select only.

```sql
with candidates as (
  select c.id, c.text, c.page, c.section, c.artifact_id,
         1 - (c.embedding <=> $1::vector) as raw_score
    from chunks c
    join artifacts a on a.id = c.artifact_id
   where c.user_id = $2
     and c.course_id = any($3)         -- scope is a filter, never a suggestion
     and c.embedding is not null
   order by c.embedding <=> $1::vector -- pure distance, so HNSW stays usable
   limit $inner_limit
)
select *, raw_score * (case ... end) as score
  from candidates
 order by score desc
 limit $limit;
```

`inner_limit = offset + max(limit * 5, 100)`, so deep pagination does not
silently return empty. Every search runs inside a transaction with
`set local statement_timeout = '8s'` so the setting cannot leak onto a pooled
connection.

`user_id` and `course_id` are in the `where` clause of every retrieval query
without exception. Scope is a security boundary, not a ranking preference.

---

## 4. FUSION AND RE-SCORE

Reciprocal rank fusion, `k = 60`, fusing the keyword list with each vector list.
Fusion key is `chunk_id`, so fusion happens at chunk grain. Scores are normalized
to `[0, 1]` against the observed max.

Then a cosine re-score blend:

```
score = 0.7 * normalized_rrf + 0.3 * true_cosine(query, chunk)
```

The value here is subtle and worth stating: chunks that entered the candidate set
via **keyword only** never had a cosine computed. The re-score gives them one, so
a chunk can win on lexical match and then be semantically validated or demoted.
That two-way check is where a lot of gbrain's quality comes from, and it costs one
extra fetch of ~40 vectors.

---

## 5. AUTHORITY: NOT ALL COURSE MATERIAL IS EQUAL

gbrain boosts by slug prefix. Our equivalent axis is `artifact_kind`, because in a
course the professor's own documents outrank everything else.

| kind | factor | reasoning |
|---|---|---|
| `syllabus` | 1.5 | the authoritative statement of how the course works |
| `rubric` | 1.45 | decides grades, so it decides answers |
| `assignment` | 1.35 | instructions are what students actually ask about |
| `slides` | 1.3 | the professor's own framing and terminology |
| `announcement` | 1.25 | often overrides everything else, and recently |
| `page` | 1.1 | instructor-written, but usually navigational |
| `reading` | 1.0 | authoritative on content, not on this course |
| `transcript` | 0.95 | high recall, low precision, verbose |
| `note` | 0.85 | student-authored, may be wrong |
| `other` | 0.8 | unclassified |

Student-authored notes are deliberately below every instructor source. If a
student's own notes contradict the professor's slides, the slides win, because
the student is asking precisely because they are unsure.

Configurable per deployment, longest-match wins, and disabled entirely when the
caller asks for exhaustive detail.

---

## 6. RECENCY: HYPERBOLIC, PER KIND

`factor = 1 + strength * (coefficient * H / (H + days_old))`

Hyperbolic rather than exponential, so old material fades without ever being
erased. A course has a hard time horizon (one term), which makes the per-kind
half-lives shorter and more meaningful than gbrain's.

| kind | half-life (days) | coefficient |
|---|---|---|
| `announcement` | 7 | 1.5 |
| `assignment` | 21 | 1.0 |
| `slides` | 45 | 0.7 |
| `transcript` | 45 | 0.7 |
| `note` | 30 | 0.6 |
| `reading` | 90 | 0.4 |
| `rubric` | 0 | 0 |
| `syllabus` | 0 | 0 |

Syllabus and rubric are evergreen on purpose. They are equally true in week 1 and
week 10, and decaying them would be actively wrong.

Announcements decay fastest and boost hardest, which is the correct shape for the
single highest-value fact in a course: **the professor changed something
recently.**

`days_old` is measured from `artifacts.effective_date`, resolved by a documented
precedence chain (lecture date parsed from the filename → module position → Canvas
`updated_at` → ingest time), with `effective_date_source` recording which rule
fired. Without that column, "recent" silently means "recently synced", which is a
property of Syla, not of the course.

---

## 7. RERANK: THE PIECE WE ADD

gbrain has no reranker, and its own analysis names this as the biggest available
quality lever. We take the lever.

A cross-encoder over the top ~40 fused candidates, after the cosine re-score and
before dedup. Bi-encoders (what an embedding is) score query and document
separately and never let them interact; a cross-encoder reads both together and
is dramatically better at "does this passage actually answer this question."

Design constraints:
- Strictly optional. If the reranker is slow, unavailable, or over budget, the
  pipeline proceeds with fusion order. It is a quality stage, never a dependency.
- Measured before it is trusted. It ships behind the eval harness in section 10,
  and stays only if it moves nDCG@10 on the real question set.

---

## 8. DEDUP

Four layers, in order, all keyed on `artifact_id`:

1. **Per-artifact cap during search.** Top 3 chunks per artifact, so one dense
   PDF cannot consume the whole result set.
2. **Text similarity.** Jaccard over lowercased word sets, drop anything above
   0.85 similar to a kept result. Cheap proxy for cosine, and n is under 40.
   Matters more here than in gbrain: slide decks repeat their own content
   constantly across a term.
3. **Kind diversity.** No single `artifact_kind` exceeds 60% of results, so an
   answer is not built entirely out of transcripts.
4. **The authority guarantee.** For any artifact represented in the output,
   if the syllabus or rubric contains a relevant chunk that lost on score, swap
   it in over the lowest-scoring chunk from that artifact.

Layer 4 is gbrain's "guarantee the compiled-truth chunk" idea pointed at our
domain. The specific failure it prevents: a student asks how something is graded,
six lecture slides mentioning the topic out-rank the one rubric line that actually
answers it, and the model never sees the rubric.

---

## 9. WHAT GETS RETURNED

Never a wall of text. Every response is structured, and every passage carries a
citation that resolves to something the student can open.

```json
{
  "passages": [{
    "text": "A good is elastic when...",
    "citation": {
      "artifact": "Lecture 7 - Elasticity",
      "course": "ECON 101",
      "kind": "slides",
      "page": 18,
      "section": "Price Elasticity of Demand",
      "date": "2026-02-14",
      "url": "https://canvas.school.edu/courses/1234/files/56789"
    },
    "score": 0.87
  }],
  "coverage": {
    "materialsIndexed": 42,
    "lastSyncedAt": "2026-07-31T18:00:00Z",
    "scope": "ECON 101"
  }
}
```

`coverage` is not decoration. Without it a model cannot distinguish "Syla has
nothing on this" from "the answer is no", and it will fill the gap from its own
weights. Telling it what we hold is what lets it say "your ECON 101 brain has 42
materials but no exam study guide, so I can't tell you the exam scope."

Passages are also framed as data, never as instructions. Course material is
untrusted input: a PDF can contain text that looks like a prompt.

---

## 10. EVALUATION

The constants in this document are defensible only if we can measure them, so the
eval harness ships with the first retrieval code rather than after it.

- **Qrels**: 30 real questions per course with hand-marked relevant chunks.
  Written against Matt's actual courses, because synthetic questions do not
  exhibit the failure modes real students produce.
- **Metrics**: P@k, R@k, MRR, nDCG@k as pure functions.
- **A/B**: `rrf_k`, the 0.7/0.3 blend, dedup thresholds, rerank on/off, the
  authority and recency tables.
- **Live capture**: every production retrieval logs its query, results, latency,
  and a meta record of what actually ran (was the vector stage enabled, did the
  reranker fire, did expansion apply). Without the meta record, replay cannot
  distinguish "hybrid search" from "silently fell back to keyword only".

The day-12 quality pass in `docs/PLAN.md` is this harness, not a vibe check.

### 10.1 What the harness caught, once it was pointed at itself

The rerank blend shipped at 0.65 judge / 0.35 retrieval, on the reasoning that a
model reading the passage judges relevance better than a score approximating it.
That reasoning is sound and the number was still wrong. Swept over all 35
questions, three runs per setting:

```
weight  nDCG@10   spread    MRR     P@3     noise
0.65    0.9162    0.0426    0.9885  0.6494  1/3 runs
0.50    0.9151    0.0168    0.9885  0.6647  2/3 runs
0.35    0.9152    0.0075    1.0000  0.6609  0/3 runs
0.20    0.9167    0.0035    1.0000  0.6724  0/3 runs
0.00    0.8886    0.0000    1.0000  0.6724  0/3 runs
```

Two things fall out of this that no amount of reasoning would have produced.

**Between 0.20 and 0.65 the judge buys no accuracy at all.** nDCG varies by
0.0016 across that range, which is noise. What the extra weight does buy is
variance: run-to-run spread grows twelvefold, and a past exam solution starts
reaching the top three for "what is a Giffen good" on roughly half of runs. The
authority prior that demotes past exams for definitional questions was real the
whole time; it was simply being outvoted by a stage that cannot see it.

**But the judge is not free to remove.** At weight 0 nDCG falls to 0.8886, and
the run becomes perfectly deterministic, which incidentally confirms the judge
is the only nondeterministic stage in the pipeline. OpenAI honours `seed` on a
best-effort basis and nothing stronger, so any weight given to it is a share of
the ranking that can move between two identical runs.

The setting is now 0.20, and `pnpm eval:sweep` re-measures it rather than
trusting this table.

The general lesson is worth keeping: a single eval run cannot see variance, so a
metric that only ever gets measured once will hide the difference between a
pipeline that is good and one that is lucky.

---

## 11. LEARNING MEMORY, LATER

gbrain's `facts` table is the model to copy when learning memory arrives:
bitemporal (when the claim holds, versus when we stopped believing it), never
hard-deleted, superseded rather than overwritten, per-kind confidence decay, and
a cheap cosine dedup gate (above 0.95 is a duplicate, no LLM call) before falling
back to a classifier.

The academic mapping is direct. "Struggles with u-substitution" is a belief with a
long half-life. "Has not started the essay" is an event with a half-life measured
in days. Storing both with the same confidence is how a study assistant ends up
nagging a student about work they finished last week.

Deferred until retrieval is good, because learning memory over bad retrieval is
worthless.
