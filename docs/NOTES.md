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
| Slide input | The PDF itself, as a document block | Slides are visual. Text extraction already mangles maths on the econ decks (astral-plane characters, surrogate pairs). Vision over the page sees the graph, the layout, and the notation as rendered. |
| Page images | Not rendered by us | `unpdf` page rasterisation needs a canvas binding on Vercel. Native PDF document input removes the dependency entirely. |
| Output shape | Structured outputs, not markdown | The note renders into a designed UI, is chunked back into the index, and must guarantee every section carries a slide page. A prose blob guarantees nothing. |
| Generation timing | Lazy, on first open, plus a pre-warm of the two most recent lectures per active course | Eagerly generating every lecture of every course is the single largest cost in the product and most of it is never read. |
| Transcript source | The captions Panopto and Kaltura already generated, fetched by the extension in the student's own session | Free, already timestamped, and the same trust posture as the Canvas `/api/v1` bet. ASR is the fallback, not the default. |
| Slide↔transcript alignment | Embedding cosine match, transcript windows to slide text | We already embed everything. No new dependency, and it gives every spoken passage a slide anchor. |

---

## 2. COST, WHICH DRIVES EVERYTHING

A 40-slide deck sent as a PDF document is roughly 80k input tokens. Note output
is roughly 6k.

| Model | In / out per MTok | Per lecture | 25 lectures × 5 courses |
|---|---|---|---|
| Opus 5 | $5 / $25 | ~$0.55 | ~$69 |
| Sonnet 5 | $3 / $15 (intro $2 / $10) | ~$0.33 | ~$41 |
| Sonnet 5, batch | 50% off | ~$0.17 | ~$21 |

Pro is $8/month. **Eagerly generating a semester loses money on every single
Pro user**, at any model, by a factor of two to eight.

Four mitigations, all required:

1. **Lazy generation.** Notes are written when a student first opens that
   lecture. Cached forever, keyed on the deck's `content_hash`, so a re-sync of
   an unchanged file is free.
2. **Pre-warm two per course.** The most recent two lectures of each active
   course are generated ahead of time, because those are the ones a student
   opens. Everything older is written on demand.
3. **Batch for backfill.** Pre-warm runs through the Batches API at 50%. It is
   not latency-sensitive.
4. **A metered ceiling.** `notesPerMonth` in `packages/core/src/plans.ts`,
   enforced where the generation actually happens, same shape as
   `maxFileBytes`. Free: 3 (enough to feel it). Pro: 60. Plus: 150.

Realistic Pro usage of 15 to 25 notes a month lands at $5 to $8 of inference on
Sonnet 5, which is still thin. **Revisit the $8 price for Pro once real usage
exists.** `docs/BILLING.md` modelled $8 against retrieval costs alone, before
this feature existed, and that model is now out of date.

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
