# SYLA — LECTURE NOTES ENGINE

Status: v0, written 2026-08-02.

- `docs/PRODUCT.md` §8 is the Classroom Brain this feeds.
- `docs/RETRIEVAL.md` is how the resulting notes get found.
- `docs/DASHBOARD.md` is where they get read.

Two pipelines, one output schema:

- **Pro**: lecture slides → structured study notes.
- **Plus**: lecture slides + what the professor actually said → the same notes,
  fused, timestamped, and containing everything that was never on a slide.

---

## 0. THE STANDARD

Not a summary. A summary compresses; a note *teaches*. The bar is: a student
who missed the lecture can read the note and sit the exam.

Concretely, a note must carry every concept the deck introduces with a real
definition, every formula in rendered math with its variables named, an
explanation of every graph and diagram (what the axes are, what the shift
means, what it implies), the professor's own worked examples, where students
get it wrong, and what is likely tested. Every one of those carries the slide
page it came from.

The transcript is not the product. The notes are.

---

## 1. DECISIONS LOCKED

| Decision | Choice | Why |
|---|---|---|
| Slide input | Extracted text for every page, plus the PDF itself for the ~10% of pages the text layer cannot represent | Measured: a slide page is 112 tokens of text and a rendered page image is 4,784. Sending the whole deck as a document pays ~40x for something the text layer already gives up for free. See §2. |
| Which pages get vision | Pages with no extractable text, plus `math_score >= 0.3` | Both signals already exist. `0007_math_density.sql` was written for exactly this. |
| Page images | Never rendered by us | The flagged pages are split out with `pdf-lib` and sent as a document subset. Pure JavaScript, so no canvas binding on Vercel. |
| Output shape | Structured outputs, not markdown | The note renders into a designed UI, is chunked back into the index, and must guarantee every section carries a slide page. A prose blob guarantees nothing. |
| Generation timing | Lazy, on first open, plus a pre-warm of the two most recent lectures per active course | Eagerly generating every lecture of every course is the single largest cost in the product and most of it is never read. |
| Transcript source | The captions Panopto and Kaltura already generated, fetched by the extension in the student's own session | Free, already timestamped, and the same trust posture as the Canvas `/api/v1` bet. ASR is the fallback, not the default. |
| Slide↔transcript alignment | Embedding cosine match, transcript windows to slide text | We already embed everything. No new dependency, and it gives every spoken passage a slide anchor. |

---

## 2. COST, WHICH DRIVES EVERYTHING

### 2.1 Measured, not estimated

Against the real corpus (87 slide decks, 1,971 pages, ECON 10A and PSTAT 100):

| | |
|---|---|
| Mean deck | **2,544 text tokens over 22.7 pages** |
| Median deck | 1,849 tokens |
| Mean page | **112 tokens** |
| Pages yielding no extractable text | 64 of 1,971, **3.2%** |
| Pages with `math_score >= 0.3` | **7.5%** |

**Slides are sparse.** A page of lecture slides is a heading and five bullets,
not a page of prose. The instinct to send the whole deck to a vision model is
paying a hundred times over for something the text layer already gives up for
free.

### 2.2 What a page actually costs

Claude's native PDF input bills **both** halves of every page: the extracted
text layer, plus the page rendered as an image at roughly 4,784 tokens on the
high-resolution tier that Opus 5 and Sonnet 5 sit in. So on a mean deck:

| Input strategy | Input tokens | Notes |
|---|---|---|
| Whole deck as PDF | ~111,000 | 22.7 pages × 4,784 image, plus text |
| Text only | ~4,000 | 2,544 deck + ~1,500 course context |
| Text + vision on flagged pages only | ~15,000 | ~10% of pages sent as a page subset |

Output is ~3,000 tokens either way.

### 2.3 Per lecture

| Approach | Haiku 4.5 | Sonnet 5 | Opus 5 |
|---|---|---|---|
| Whole deck as PDF | — | $0.38 | $0.63 |
| Text only | $0.019 | $0.057 | $0.095 |
| **Text + selective vision** | **$0.030** | **$0.090** | **$0.150** |

**Output is the dominant cost on the text paths**, roughly 79% of the bill on
Sonnet 5. The single biggest lever is therefore not the model and not the
images: it is how long the note is. A 2,000-token note instead of 3,000 is a
third off, and a note that pads is worse to read anyway.

### 2.4 The strategy

**Text first, vision only where the text is known to be lying.** Two triggers,
both of which already exist in the schema:

1. **A page with no extractable text.** 3.2% of pages. Almost always a graph, a
   diagram, or a rendered equation.
2. **`math_score >= 0.3`.** 7.5% of pages. PDF maths extraction is exactly what
   produced the astral-plane characters and surrogate-pair failures on the econ
   decks, so a high score means the extracted text is not trustworthy.

`0007_math_density.sql` already says this out loud: *"Recovery (a vision pass)
is roughly a hundred times the cost of embedding and runs only where this score
says there is something to recover."* The architecture was anticipated; this is
its first real consumer.

Flagged pages are sent by **splitting the PDF to just those pages with
`pdf-lib`** and passing the subset as a document block. Pure JavaScript, no
canvas binding, no native dependency on Vercel. Rasterising ourselves at a
lower resolution would cut the vision slice by a further 3x and is the fallback
if the flagged ratio turns out higher than measured.

On top of that, four multipliers:

1. **Lazy generation.** Notes are written when a student first opens that
   lecture. Cached forever on the deck's `content_hash`, so re-sync is free.
   Students open maybe a third of their lectures, so this is roughly a 3x cut.
2. **Pre-warm two per course** through the Batches API at 50%. Those are the
   lectures a student actually opens; everything older waits to be asked for.
3. **Prompt caching** on the course context block, which is identical across
   every lecture of a course.
4. **A metered ceiling.** `notesPerMonth` in `packages/core/src/plans.ts`,
   enforced where the tokens are actually spent, same shape as `maxFileBytes`.

### 2.5 Where that lands

125 notes (5 courses × 25 lectures), selective vision, lazily generated at a 35%
open rate, half of the pre-warm batched:

| | Per semester | Per month |
|---|---|---|
| Haiku 4.5 | ~$1.30 | ~$0.35 |
| Sonnet 5 | ~$4.00 | ~$1.00 |
| Opus 5 | ~$6.60 | ~$1.70 |

Against $8/month Pro, all three work. Against the whole-deck-as-PDF approach at
$47 to $79 a semester, none of them did.

`docs/BILLING.md` still needs revisiting, but the conclusion has flipped: notes
are affordable at the current price, and the earlier claim that they lose money
on every Pro user was an artifact of a bad input estimate.

---

## 3. MODEL CHOICE IS AN OPEN DECISION

The note pass is a well-specified extraction and synthesis task with the entire
source document in context. That is the profile Sonnet 5 handles at near-Opus
quality for a third of the cost, and cost is load-bearing here.

Against that: this is the product's quality bar, and the whole pitch is
"Granola quality". Opus 5 is the default the API guidance recommends and the
better model for judgement calls about what matters in a lecture.

**Settle it with the eval harness, not an argument.** Generate the same eight
lectures across both models, blind-rank them on the §0 standard, and record the
result in `apps/web/evals/`. Until that runs, build against `claude-opus-5` and
keep the model id a single constant.

The fused Plus pass (reconciling a transcript against slides, deciding what the
professor emphasised) is genuinely harder reasoning and should stay on Opus 5
regardless of how the Pro pass lands.

Model API specifics that matter:

- Thinking is **on by default** on Opus 5. Omitting `thinking` runs adaptive.
- `max_tokens` caps thinking plus output together. Notes want ~16k.
- `temperature`, `top_p`, `budget_tokens` all return 400. Steer with prompting.
- Use the Files API (`files-api-2025-04-14`) rather than inlining base64. The
  same deck is used for the note, then the quiz, then the flashcards; upload
  once and reference by `file_id`.
- Put the document first and the instruction last so prompt caching covers the
  deck across all three calls.

---

## 4. THE SLIDES PIPELINE (PRO)

```
artifact (kind=slides, parse_status=parsed)
   │
   ├── already has a note for this content_hash?  →  serve it, cost zero
   │
   ├── upload PDF to Files API (once per artifact, file_id cached)
   │
   ├── one structured-output call
   │     document(file_id) + parsed page text + course context
   │     → LectureNote (§7)
   │
   ├── validate: every section cites a page that exists in the deck
   │
   ├── persist to lecture_notes
   │
   └── chunk + embed into the Brain (§8, gated on the retrieval eval)
```

**Course context in the prompt** is what makes these notes *this professor's*
notes rather than generic ones: course code, professor, the syllabus's grading
breakdown, and the titles of the surrounding lectures. A note that knows
Lecture 9 follows Lecture 8 can say "this extends last week's budget
constraint" instead of re-deriving it.

**Validation is not optional.** A cited page that does not exist in the deck is
a fabricated citation, which is worse than no citation. Reject and regenerate
once; on a second failure, store the note with the bad citations stripped and
mark it `degraded` so the UI can say so.

---

## 5. THE VIDEO PIPELINE (PLUS)

The research finding that shapes this: **lecture video is almost never
downloadable.** Panopto and Kaltura sit behind LTI, downloads are disabled by
default, and every school configures them differently. Building on video
download would be building on sand.

But both platforms **auto-generate captions**, and a student viewing a session
can reach the transcript. The extension already rides that session.

```
extension detects a Panopto / Kaltura / Echo360 player in a Canvas tab
   │
   ├── pull the caption track (VTT, timestamped) for that session
   │      ↳ no captions available?  →  pull audio, transcribe (fallback)
   │
   ├── POST to /api/ingest as an artifact of kind `transcript`
   │
   ├── ALIGN: window the transcript into ~60s spans, embed each,
   │           cosine-match against each slide's embedded text,
   │           assign every span the best-matching slide page
   │
   ├── one Opus 5 call over (slides PDF + aligned transcript)
   │     → LectureNote, plus spokenOnly / emphasis / examHints
   │
   └── same persistence and indexing as §4
```

**Alignment is the differentiator and the hard part.** It is what turns two
documents into one note: "the professor spent nine minutes on slide 12 and
worked an example that is not on any slide." Monotonicity helps a lot as a
prior (lecture spans move forward through the deck) and should be used to
smooth the raw cosine assignment.

**ASR fallback pricing**, if captions are unavailable: roughly $0.25 per 50
minute lecture at current rates. Affordable inside a $15 to $20 Plus tier, but
it is a real per-lecture bill and belongs under the same monthly ceiling.

**Exam hints are grounded or they do not exist.** Every entry in `examHints`
requires a verbatim quote and a timestamp. No evidence, no hint. This is the
citation discipline applied to the highest-stakes, most tempting-to-fabricate
field in the whole schema, and it is the field most likely to make a student
distrust the product if it is wrong.

---

## 6. DATA MODEL

```sql
lecture_notes
  id              uuid pk
  user_id         uuid not null references users(id) on delete cascade
  course_id       uuid not null references courses(id) on delete cascade
  artifact_id     uuid not null references artifacts(id) on delete cascade
  transcript_id   uuid references artifacts(id) on delete set null
  source_hash     text not null   -- deck content_hash (+ transcript hash)
  tier            text not null   -- 'slides' | 'fused'
  status          text not null   -- 'queued'|'writing'|'ready'|'degraded'|'failed'
  model           text not null
  doc             jsonb not null  -- the LectureNote (§7)
  lecture_number  int
  lecture_date    timestamptz
  input_tokens    int
  output_tokens   int
  cost_usd        numeric(10,6)
  created_at      timestamptz default now()
  unique (artifact_id, source_hash, tier)
```

The unique key is what makes re-sync free: same deck, same note. A changed deck
produces a new row rather than overwriting, so a student who read a note before
the professor edited the slides can still see what they read.

`cost_usd` per row exists from day one. Per-user cost was a stated risk in
`docs/PLAN.md` §8 and this feature is where it becomes real.

```sql
study_artifacts        -- quizzes, flashcards, cheat sheets
  id, note_id, kind, doc jsonb, created_at
  unique (note_id, kind)
```

Artifact kinds to add: `transcript` already exists in the enum. Add
`lecture_note` so generated notes are distinguishable from student-uploaded
`note` artifacts at every ranking and filtering site.

---

## 7. THE OUTPUT SCHEMA

One schema, both pipelines. Plus-only fields are null on the slides pipeline.

```ts
LectureNote {
  title, lectureNumber, oneLine,
  concepts:   [{ name, definition, whyItMatters, pages[] }],
  formulas:   [{ name, latex, variables: [{ symbol, meaning }], whenToUse, page }],
  figures:    [{ caption, axes, whatItShows, whatShiftsIt, page }],
  sections:   [{ heading, body /* markdown + $latex$ */, pages[] }],
  examples:   [{ setup, steps[], answer, page }],
  mistakes:   [{ mistake, why, correction }],
  takeaways:  [string],
  studyGuide: { mustKnow[], likelyTested[], prerequisites[] },

  // Plus only
  spokenOnly: [{ text, timestamp, nearestPage }] | null,
  emphasis:   [{ what, evidence, timestamp }]    | null,
  examHints:  [{ claim, evidenceQuote, timestamp }] | null,
}
```

`pages` on everything is the non-negotiable field. It is what makes the note
citable, what lets the reader link a section to the source PDF, and what lets
the Brain answer "where did she cover this" with a slide rather than a
paraphrase.

---

## 8. FEEDING NOTES BACK INTO THE BRAIN

Notes are chunked and embedded like any artifact, so
`search_course_materials` finds them and a new MCP tool
`get_lecture_notes(course_id, lecture?)` returns them whole.

**This is the riskiest part of the feature and it must be gated on the eval.**

Generated notes restate the slides in cleaner prose. Cleaner prose embeds
*better* against a student's natural-language question than the professor's
terse slide does. The failure mode is retrieval quietly preferring Syla's
paraphrase over the professor's own words, which inverts the authority model in
`docs/RETRIEVAL.md` §5 and breaks the promise that citations point at real
course material.

Three mitigations:

1. **Authority weight 0.9.** Findable, but below `slides` at 1.3 and below
   every instructor-authored kind. A note should never outrank its own source.
2. **Dedup awareness.** Layer 2's Jaccard test will see high similarity between
   a note chunk and its source slide. When it fires, keep the source.
3. **The gate.** `pnpm eval` before and after indexing notes on the real
   corpus. Any nDCG or recall regression outside tolerance blocks the merge.
   The harness exists precisely for changes like this one.

If the eval regresses and cannot be fixed by weighting, ship notes as a
*reading surface only* and keep them out of the index. The dashboard feature
still works; the Brain simply keeps citing the professor.

---

## 9. STUDY MODE

Quizzes, flashcards, and cheat sheets generate **from the note, not from the
slides**. The note is ~6k tokens of already-distilled content against ~80k for
the deck, so it is roughly ten times cheaper, and it is strictly better input:
the hard extraction work is already done and validated.

Each is one structured-output call, cached in `study_artifacts` keyed on the
note, and regenerable on request. Haiku 4.5 is likely sufficient here and
should be measured against Sonnet 5 on the same eval.

Every quiz question carries the slide page it tests, so a wrong answer links
back to the material.

---

## 10. FAILURE MODES, STATED HONESTLY

**A deck that is pure images with no text layer.** Vision handles it; the
existing `needsOcr` path does not need to fire. Costs more tokens.

**A 200-page textbook chapter uploaded as "slides".** Bounded by the existing
`ABSOLUTE_MAX_FILE_BYTES` and by a page-count check before generation. Notes on
a 200-page document are a different product.

**Mislabelled artifacts.** `kind=slides` comes from a classifier. A syllabus
classified as slides produces a strange note. Cheap guard: skip generation for
decks under 5 pages unless the student asks explicitly.

**Captions that are wrong.** ASR captions mishear technical vocabulary
constantly ("heteroskedasticity" is not going to survive). The slides are the
spelling authority in the fused pass, and the prompt must say so.

**The student's school disables caption access entirely.** Plus degrades to
Pro-quality notes for that course, and the UI says which, rather than silently
producing worse notes at a higher price.
