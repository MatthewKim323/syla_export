# SYLA · DASHBOARD OVERHAUL

Status: **closed 2026-08-04.** Written 2026-08-03 as a work list; kept as the
build log for what shipped and why. Not a plan any more — do not pick tasks out
of it without checking §0.3 first.

| Phase | | |
|---|---|---|
| 0 | Primitives, status vocabulary, type gate | **shipped** |
| 1 | Rail v3, command palette, mobile shell | **shipped** |
| 2 | Semester home, plan band | **shipped** |
| 3 | Class as four surfaces | **shipped** |
| 4 | Lecture notes engine | **not started** — blocked on `ANTHROPIC_API_KEY`, and it is the engine lane's work, not the control plane's |
| 5 | Study mode | **not started** — blocks entirely on Phase 4 |
| 6 | Assignment workspace | **not started** — a new feature rather than a redesign |
| 7 | Settings, activity log, export | **shipped** (per-tool permissions deliberately deferred, §0.1) |
| 8 | Health | **shipped** |
| 9 | Onboarding | **shipped.** Stripe (9.4) is three environment variables away, not code |
| 10 | Quality gates, docs | **shipped** |

**Phases 4, 5, and 6 were never overhaul work.** They are product features that
happened to be listed here because this document tried to be the whole roadmap.
The redesign is finished; those are the next thing, and they belong to whoever
owns the engine.

- `docs/PRODUCT.md` is what Syla is. Canonical. This document does not restate it.
- `docs/DASHBOARD.md` is the v2 IA. This supersedes it and will be folded back in
  at the end (task 10.6).
- `docs/NOTES.md` is the engine that fills half of these screens with content.
- This document is the complete work list for taking the control plane from
  "four screens that prove the pipeline works" to the product `PRODUCT.md` §15
  and §16 describe.

Every task below is written to be executed on its own, by someone who has read
`PRODUCT.md` and nothing else. If a task needs a decision made outside it, that
decision is named in the task rather than left to the person doing it.

---

## 0. THE ONE DECISION THIS DOCUMENT MAKES

**The dashboard is the trust and control surface for a context layer that lives
somewhere else.**

That is not a diminished role. It is the reason a student believes the answer
ChatGPT just gave them about their midterm. The conversation happens in the
assistant; the evidence that the assistant is telling the truth happens here.

So every screen answers exactly one of five questions:

| | question | why it is here |
|---|---|---|
| 1 | **What is due, and what changed?** | The two facts a student acts on weekly. `PRODUCT.md` §10, §22 |
| 2 | **What does Syla actually know?** | Source coverage is what makes a citation checkable. §19, §20 |
| 3 | **What can reach it?** | Permission and revocation are the product, not a settings page. §35 |
| 4 | **Is it working?** | A silent failure in ingestion looks identical to a class with no material. §16 |
| 5 | **How do I read this lecture?** | The one surface that is read rather than managed. §8.1 |

A screen that answers none of these is a chatbot in disguise and does not ship.
There is still no composer anywhere in this product.

---

## 0.1 DECISIONS LOCKED

Taken 2026-08-03. These were open questions in the first draft of this document
and they are now settled. Anything below inherits them.

| Decision | Choice | Why |
|---|---|---|
| Where the build starts | **Phase 0, then Phase 4** | Phase 0 is roughly a day of work that stops every screen after it being built twice. The notes engine is the longest pole and follows immediately, before the screens that display it. |
| The deadline view (2.2) | **Grouped list first, timeline only if the list fails** | A list a third of the size never lies about density. Build the timeline when a real corpus shows the list hiding a collision, not before. |
| Per-tool permissions (7.3) | **Deferred.** The activity log carries Phase 7 | Showing exactly what left the account is the trust win. Thirteen toggles is a settings screen nobody visits, and a switch that does not change behaviour is worse than no switch. Revisit when a real student asks. |
| Note scope (4.4) | **Current term, lazy plus pre-warm two** | Roughly $1/month on Sonnet at a 35% open rate. Past terms generate on demand rather than never, because a student revising for a final in week ten is a real person. |

---

## 0.2 BUILD LOG, 2026-08-03

Written during the overnight run so the state survives the session.

**Two agents were working in this repo at once.** A second session was building
the notes and study engine in `/Users/matthewkim/dev/syla` while this work was
underway: it created `packages/core/src/study.ts`, a study-signals migration,
and changes to `retrieval.ts`. Git branches do not isolate a working tree, so
both sessions were writing the same files, and the two independently chose the
migration number `0018`.

This lane moved to a separate git worktree to stop that: branch `overhaul-ui`
at `/Users/matthewkim/dev/syla-overhaul`. The division that fell out of it is a
good one and worth keeping if a second session runs again:

| lane | owns |
|---|---|
| engine | Phase 4 notes, Phase 5 study, retrieval, `lib/` and `api/` |
| control plane | Phase 0 primitives, Phases 1, 2, 3, 8, and the `app/` routes |

Migrations collided twice and were renumbered both times. This lane now owns
`0019_plus_tier.sql`, `0023_health_stats.sql`, and `0024_assistant_activity.sql`.

**Two numbers were duplicated across the lanes before that** (`0020` and
`0021`), which is the predictable cost of two sessions numbering migrations
against the same tree. Worth a convention if it happens again: claim the number
by creating an empty file the moment the work starts.

**Done in this lane.** The type gate (34 pre-existing violations of
`noUncheckedIndexedAccess`, so `pnpm typecheck` had never passed at the root),
the status vocabulary, the primitive layer, the semester rebuild with the plan
band, the health page, and the four class surfaces. Every commit sits behind a
green typecheck, a green build, and five green offline eval suites.

**Found on the way, and fixed.** `subscription_tier` in Postgres held only
`('free','pro')` while `plans.ts` has defined a priced Plus tier since notes
landed, so writing `plus` would have failed at the database for the first person
who bought it.

**Deliberately not done, and why.** A retry button on the health page's
unindexed-chunks notice: `/api/embed/run` authenticates by device token, so a
browser session cannot start it, and widening a cost-bearing endpoint to session
auth is not a 3am change. Per-artifact chunk counts on the materials tab: an
honest one needs a grouped view, and the alternative is the exact saturating
count `0011_course_stats.sql` exists to prevent.

**Second pass, same night.** Settings with the assistant activity log, data
export, the command palette, the real brand mark, the mobile shell, and a lint
pass.

`assistant_activity` is the one worth calling out. `RETRIEVAL.md` §10 described
a production retrieval log as shipped and nothing wrote one, so the strongest
trust affordance in the product was a paragraph in a design document. It now
records every tool call rather than only searches, because a log covering
search alone implies the other tools disclose nothing, and "what is due this
week" gives up a student's deadlines as much as a search gives up their notes.

The mobile shell was outright broken: a fixed 252px rail in a flex row with no
breakpoint, so a 390px screen gave the content 138px.

**Verified, mechanically.** Root `pnpm typecheck` clean, `next build` clean,
all five offline eval suites green, every route under `app/(app)` has a
`loading.tsx`, no hardcoded hex outside the palette. Lint is identical to
`main` at 6 pre-existing problems, none introduced.

**Not verified.** Nothing here has been seen rendered. The pages sit behind
auth a headless check cannot pass, so the first real look is yours. The likely
nits are spacing on the plan band and the class tab bar, and the palette's
behaviour on a corpus large enough for the 8-result cap to bite.

---

## 1. WHAT IS TRUE TODAY

Grounding, so nothing below is planned against an imagined starting point.

**Built and working.** Extension collector, ingest with change detection, chunk
and embed, the 13-stage retrieval pipeline with reranking and contextual
retrieval, MCP over OAuth 2.1, eight MCP tools, the ChatGPT connector and
widget, the ChatGPT panel, billing code, evals at nDCG@10 0.919, the adversarial
audit, the 39-check preflight.

**Built as UI.** Semester home (three stat cards, workload, change digest, brain
cards), `/courses`, a course page (upcoming plus a flat source list), the note
reader with layer preferences and an outline, `/connections`, `/connect`.

**Specified and not built.** The lecture-note generator. Nothing in the repo
writes a `lecture_notes` row: the schema, migration, reader, and rail counts all
exist and there is no producer. Study mode is three disabled buttons. The fused
Plus pipeline, math vision recovery, and learning memory are documents.

**In flight, uncommitted.** The brand moved from `#2563EB` to navy `#061A3B`
with a lifted `#1B4A8F` for interactive text. `usage_costs` instrumentation.
A PDF overstrike fix. A sync-status correctness fix.

**Missing outright**, against `PRODUCT.md` §15: settings of any kind, permission
controls, retrieval activity, learning-memory controls, data export, a materials
browser worth the name, assignment detail, grades, announcements, sync-error
resolution, usage visibility, and a term concept that is not a string parsed off
a Canvas course row.

---

## 2. TARGET INFORMATION ARCHITECTURE

```
/                                     Semester        due · changed · at risk
/courses                              All courses
/courses/[id]                         Course overview
/courses/[id]/lectures                Lecture list
/courses/[id]/lectures/[noteId]       The note reader
/courses/[id]/lectures/[noteId]/quiz         Study mode
/courses/[id]/lectures/[noteId]/flashcards
/courses/[id]/lectures/[noteId]/cheatsheet
/courses/[id]/materials               Source browser, scoped
/courses/[id]/work                    Assignments and exams
/courses/[id]/work/[assignmentId]     Assignment workspace
/courses/[id]/announcements
/courses/[id]/grades
/courses/[id]/settings                Pause, remove, re-sync
/changes                              Full change history
/library                              Every source across every course
/health                               Sync runs, failures, coverage gaps
/connections                          Assistants, browsers, permissions
/connections/activity                 What was retrieved, when, by whom
/settings                             Profile, reading, privacy, memory, data
/settings/plan                        Tier, usage, spend, upgrade
/connect                              Onboarding
```

Rail carries the semester (§3.1 of `DASHBOARD.md`, mostly built). Everything in
the second half of that list reaches the rail through a feature strip and the
command palette, not through more tabs.

---

## 3. DEFINITION OF DONE

Applies to every task in this document. A task that skips one of these is not
finished, it is staged.

1. **No hardcoded colour.** Tokens only, per `apps/web/AGENTS.md`. `accent` for
   fills and marks, `accent-ink` for anything that reads as interactive text.
2. **Three states or it does not ship.** Loading, empty, and error. Empty states
   explain why they are empty and what to do, because an empty course that says
   nothing is indistinguishable from a broken one.
3. **Every route has a `loading.tsx`.** A `loading.tsx` covers its own segment
   and every child without one, so a child route that needs its own must have it
   or it flashes the parent shell.
4. **No count that can silently saturate.** Count in the database. PostgREST
   caps at 1000 rows and a number that stops going up is worse than a blank one.
   This is `AUDIT.md` §2.1 and it is the most repeatable mistake in this codebase.
5. **Pages read through the user-scoped client.** RLS does the isolation. An
   admin client in a page component is a bug, not an optimisation.
6. **Every claim on screen is traceable.** A number links to what it counts. A
   note cites its slide. A retrieved passage names its artifact and page.
7. **Copy in house voice.** Plain, specific, no exclamation marks, no "Oops".
   Tell the student what happened and what to do.
8. **Gates pass.** `pnpm typecheck`, `pnpm lint`, and for anything touching
   retrieval or chunking, `pnpm eval` against the committed baseline.
9. **Motion is one curve at three speeds.** No new easing without deleting one.
10. **Reduced motion respected.** Every animation added is covered by the
    existing `prefers-reduced-motion` block.

---

## PHASE 0 · GROUND RULES AND PRIMITIVES

Nothing else starts until this lands. Every task after this one assumes these
primitives exist, and building screens first means rebuilding them later.

### 0.1 Finish the brand pivot

**Intent.** One navy, applied everywhere, with nothing left behind at the old
blue.

**Why.** `apps/web/AGENTS.md` now states the rule. The working tree has the
token change; it has not been propagated, and a half-applied brand is worse than
either brand.

**Scope.**
- Sweep every `.ts`, `.tsx`, `.js`, `.css`, `.html` under `apps` and `packages`
  for `2563eb`, `1d4ed8`, `dbe8fe`, and Tailwind `blue-*`. Replace with tokens.
- The ChatGPT widget's dark theme keeps a lifted `#86A9E8`. Navy on a dark
  ground is invisible and inheriting the brand there would be wrong.
- The extension panel's accent list: the default entry is currently `Blue
  #2563EB`. That list is the student's own choice of accent on someone else's
  page, so it stays a list, but the default becomes the brand navy.
- Favicon, OG image, login page, waitlist, privacy, consent screen, error pages.
- Focus rings move to `accent` and are checked against the canvas.

**Done when.** A grep for the old hexes returns nothing outside `.next`, and
every surface listed above has been opened and looked at.

**Touches.** `globals.css`, `mcp/widget.ts`, `extension/panel.js`,
`app/login`, `app/waitlist`, `app/privacy`, `app/oauth/consent`, `public/`.

### 0.2 Extract the UI primitives

**Intent.** A `src/components/ui/` layer, so a card is a card everywhere.

**Why.** Every screen currently rebuilds `card p-5` plus a `label-mono` heading
plus a divider by hand. That is why the course page and the semester page have
drifted apart in padding, radius, and divider colour. Fifty screens of that is
unmaintainable, and the overhaul multiplies the screen count by four.

**Scope.** Build, each with the states from §3:
`Page`, `PageHeader`, `Section`, `Card`, `CardRow`, `Stat`, `Chip`, `Button`,
`IconButton`, `Disclosure`, `Tabs`, `Sheet`, `Toast`, `KeyValue`, `Meter`,
`DataTable`, `Empty`, `ErrorState`, `Confirm`.

Rules: no component owns its own margin, spacing comes from the parent; every
interactive element is a real button or link; nothing takes a `className` that
overrides its own tokens.

**Done when.** The semester page and the course page are both rebuilt on these
with no visual regression, and no new Tailwind card in the tree.

**Depends on.** 0.1.

### 0.3 One status vocabulary

**Intent.** Brain status, parse status, sync status, note status, and tier all
render from one table.

**Why.** `STATUS_STYLES` is currently a private const inside the semester page,
so the course page invents its own words for the same states. A student reading
"Needs sources" in one place and "attention" in another concludes the product is
confused, and they are right.

**Scope.** `packages/core/src/status.ts` exporting label, tone, and description
for every state in the system. Tone maps to a token, never a colour. Include the
one-line explanation each state needs when it is bad, because a bad state that
does not say why is a support ticket.

**Done when.** No component defines a status label inline.

### 0.4 Layout and measure

**Intent.** Three widths, used deliberately: management `74rem`, reading
`44rem`, dense tables full-bleed with their own scroll container.

**Why.** The reader was set as a document on purpose. The management screens
were set at `max-w-4xl` because that was the default. They are different jobs
and should stop pretending to be the same one.

**Done when.** Every route uses `Page` with an explicit measure, and no page
sets a max width by hand.

**Depends on.** 0.2.

### 0.5 The state triad, enforced

**Intent.** A checklist and the components to satisfy it, plus a `loading.tsx`
for every route that exists today and every route added below.

**Why.** Rule 3 of §3 is the one most likely to be skipped under time pressure,
and it is the one a student notices immediately.

**Done when.** Every directory under `app/(app)` has a `loading.tsx`, and every
list rendering zero items renders an `Empty` with a reason and an action.

### 0.6 Write down the motion contract

**Intent.** The vocabulary already in the sidebar and the panel, documented in
`globals.css` as tokens rather than as constants copied between files.

**Scope.** One spring `cubic-bezier(0.22, 1, 0.36, 1)`, three durations
(140ms, 220ms, 500ms for layout), transform and opacity only, and the existing
`syla-unfurl` / `syla-glow-text` / `skeleton` set. Everything animating layout
declares `will-change`.

**Done when.** `Sidebar.tsx` reads its curves from tokens and the panel's inline
copy is a deliberate duplicate with a comment saying why (the extension ships
without a build step).

---

## PHASE 1 · SHELL AND NAVIGATION

### 1.1 Rail v3

**Intent.** Finish `DASHBOARD.md` §3, which is specified and half built.

**Scope.**
- **Search** at the top of the rail, filtering courses and lecture titles
  client-side, auto-expanding matches and restoring prior disclosure state on
  clear. Not semantic search: that lives in the assistant.
- **Term header** with a switcher when more than one term exists, past terms in
  one collapsed "Previous terms" disclosure.
- **Disclosure state persisted** per course id in `localStorage`. Reopening the
  app must not re-collapse the class the student was reading.
- **Feature strip**: Semester, Library, Changes, Health, Connections as a
  compact icon and label row above the account card.
- **Account card** ported from the Kali console: initials, email, tier chip,
  icon row for settings, billing, sign out. Replaces the inline sign-out button.
- Zero-note courses show one line explaining why, never an empty disclosure.

**Done when.** A student with five courses and three terms can reach any lecture
in two interactions, and reloading restores exactly what was open.

**Depends on.** 0.2, 0.3.

### 1.2 Command palette

**Intent.** `⌘K` over courses, lectures, assignments, materials, settings, and
actions.

**Why.** The rail is bounded by the term on purpose, so it cannot list
everything. The palette is how the other four hundred objects stay reachable
without adding navigation.

**Scope.** Client-side over the rail tree for courses and lectures; a debounced
server route for materials and assignments, because a term of Canvas files is
not a payload to ship to the client. Actions: sync now, generate note, connect
assistant, export data, open Canvas.

**Done when.** Every route in §2 is reachable from the palette, and it opens in
under 50ms on a corpus of 4,000 chunks.

**Depends on.** 1.1.

### 1.3 Responsive

**Intent.** The rail becomes a sheet below 900px, the outline rail collapses
into a "Contents" disclosure below 1280px, and no page scrolls horizontally.

**Why.** Students check deadlines on a phone. The product does not have to be
mobile-first, it has to not be broken.

**Done when.** Every route in §2 renders at 390px with no horizontal scroll and
no overlapping fixed elements.

---

## PHASE 2 · SEMESTER

### 2.1 Rebuild the home around due, changed, and at risk

**Intent.** Replace the three stat cards as the hero with the two facts a
student acts on.

**Why.** "Chunks indexed: 4,027" is an engineering number that answers question
2 from §0, and it currently occupies the position that should answer question 1.
Counts move to `/health`, where a student goes when they doubt the product
rather than when they are planning their week.

**Scope.** Three bands: **This week** (deadlines across courses, with the course
dot and a real relative label), **What changed** (the existing digest, promoted),
**Where you are at risk** (the existing workload analysis). Brain cards drop
below the fold and lose their counts.

**Done when.** A student opening Syla on a Sunday night sees, without
scrolling, everything due in seven days and everything that moved since they
last looked.

**Depends on.** 0.2, 0.3, 0.4.

### 2.2 The deadline list, and the collision line

**Intent.** Everything due in the next two weeks, grouped by day, with the
density stated in words.

**Why.** `PRODUCT.md` §12 names conflict detection as the cross-course value. A
timeline shows a collision as a shape, which is the better artifact and roughly
three times the work. The list gets there most of the way for a fraction of it,
as long as it says the thing a student would otherwise have to notice:

```
THIS WEEK
──────────────────────────────────
Tue 14   ● ECON 10A   Problem Set 4
Wed 15   ● PSTAT 100  Midterm 2
Wed 15   ● CS 24      Lab 6 due
Fri 17   ● ECON 10A   Midterm 1

  3 deadlines in 48 hours
```

That last line is the whole feature. A list that only lists is a worse Canvas;
a list that counts the pile-up is doing the analysis a student came for.

**Scope.** Reads `assignments` and `events`. Course hue from `palette.ts` as a
dot. Day grouping with weekday labels, past due separated. The density line is
computed, not decorative: the tightest window in the range and how many items
fall inside it. Free tier sees the list; cross-course *analysis* stays Pro, per
`plans.ts`.

**Done when.** Two exams within 48 hours are called out in words above the fold.

**The timeline is a follow-on, not a cut.** Build it when this list is in front
of a real corpus and demonstrably hides something. If that happens, the shape is
two weeks horizontal with a lane per course, and this task's data layer already
serves it.

**Depends on.** 2.1.

### 2.3 Coverage strip

**Intent.** One line per course: what Syla holds, when it last synced, and what
is missing.

**Why.** `RETRIEVAL.md` §9 makes coverage a first-class part of every MCP
response so a model can say "I do not have that". The dashboard owes the student
the same honesty, and it is the answer to question 2.

**Done when.** A course with slides but no syllabus says so on the home page.

---

## PHASE 3 · COURSE AS A REAL OBJECT

### 3.1 Course shell and tabs

**Intent.** Overview, Lectures, Materials, Work, Announcements, Grades, Settings.

**Why.** The course page is currently one column holding upcoming assignments
and a flat list of up to 200 artifacts. That is a debug view. `PRODUCT.md` §8
describes five distinct kinds of content in a Classroom Brain and they deserve
five surfaces.

**Done when.** Tab state lives in the URL, each tab has its own `loading.tsx`,
and deep links work.

**Depends on.** 0.2, 0.4.

### 3.2 Overview

**Scope.** Identity (code, name, professor, TAs, term, meeting times, Canvas
link), grading structure extracted from the syllabus, brain health, next three
deadlines, most recent announcement, and the sync summary.

**The grading structure is the interesting part.** It is in the syllabus as
prose and it is what a student actually wants to know. One extraction pass,
stored structured, cited to the syllabus page. If extraction is not confident,
show nothing rather than a guess: `RETRIEVAL.md` §5 puts the syllabus at
authority 1.5 precisely because it decides how the course works, and a wrong
grade breakdown is a serious error.

### 3.3 Lectures

**Scope.** Every slide deck for the course, with its note state: ready,
writing, queued, degraded, failed, or never asked for. Generate action per deck.
Bulk generate bounded by the plan's monthly ceiling with the count shown before
the click, not after.

**Depends on.** Phase 4.

### 3.4 Materials browser

**Intent.** The honest answer to "what does Syla know about this class".

**Scope.** Filter by kind and parse status, sort by date or size, search titles,
open the source, see chunk count per artifact, re-parse, and exclude from the
Brain. Skipped files (a 659MB CSV, per `plans.ts`) are listed with the reason
they were skipped, because a missing file with no explanation reads as a bug.

**Done when.** Every artifact state in the schema is representable, including
`pending`, `skipped`, and `failed`, each with its reason.

### 3.5 Work

**Scope.** Assignments and exams with due date, points, submission type, status,
score where known, and a link to the Canvas page. Past due separated from
upcoming, and an empty upcoming window explains itself the way
`get_upcoming_assignments` already does after `AUDIT.md` §2.6.

### 3.6 Announcements

**Scope.** Reverse chronological, full body rendered from `body_html`,
sanitised. Announcements decay fastest and boost hardest in retrieval because
they are how a professor changes something; the UI should make the recent ones
impossible to miss.

### 3.7 Grades

**Scope.** Per-assignment scores and the course total where Canvas gives it,
with an explicit statement that Syla does not compute a grade it was not given.
Grade questions are structured-record questions and must never be inferred.

### 3.8 Course settings

**Scope.** Pause syncing, force a re-sync, remove the course and its data,
override the course colour. Removal already exists in `RemoveCourse.tsx` and
moves here.

---

## PHASE 4 · THE LECTURE NOTES ENGINE

The largest single piece of missing product. `docs/NOTES.md` is the spec; these
tasks are its implementation. Nothing in Phase 3.3 or Phase 5 works until this
lands.

### 4.1 The generator

**Intent.** Slide deck to `LectureNote`, one structured-output call.

**Scope.** An Anthropic client behind `src/lib/notes/generate.ts`. Model id as a
single exported constant. Document first, instruction last, so prompt caching
covers the deck across the note, the quiz, and the flashcards. Files API rather
than inlined base64. `max_tokens` around 16k, thinking left adaptive,
`temperature` and `top_p` unset because they 400 on this model.

Course context in the prompt is what makes these *this professor's* notes:
course code, professor, grading breakdown, and the titles of the surrounding
lectures.

**Done when.** One real ECON deck produces a note that validates against
`packages/core/src/note.ts` and renders in the existing reader.

**Read first.** `docs/NOTES.md` §3 and §4, and the `claude-api` skill. Do not
write the API call from memory.

### 4.2 Selective vision

**Intent.** Text for every page, page images only where the text layer is known
to be lying.

**Scope.** Flag pages with no extractable text (3.2% measured) and pages with
`math_score >= 0.3` (7.5% measured). Split those pages out with `pdf-lib` and
send them as a document subset. Never render images ourselves: no canvas binding
on Vercel.

**Why the ratio matters.** Whole deck as PDF is roughly 111,000 input tokens.
Text plus selective vision is roughly 15,000. That is the difference between
$0.63 and $0.15 a lecture, and between a feature that works at $8/month and one
that does not.

**Done when.** A deck with a pure-image page produces a `figures` entry for it,
and the token count is logged per generation.

**Depends on.** 4.1.

### 4.3 Citation validation

**Intent.** A note never cites a page that does not exist.

**Scope.** `invalidCitations(note, pageCount)` already exists and is unused.
Wire it: regenerate once on a non-empty result, and on a second failure store
the note with bad citations stripped and status `degraded`. The reader already
renders the degraded banner.

**Done when.** A forced bad citation produces exactly one retry and then a
degraded note, and never reaches a student unmarked.

### 4.4 Lazy generation and pre-warm

**Intent.** Notes are written when a student first opens that lecture, plus the
two most recent lectures per active course generated ahead of time.

**Why.** Eagerly generating every lecture of every course is the single largest
cost in the product and most of it is never read. Students open roughly a third
of their lectures.

**Scope.** Cache on the deck's `content_hash` so a re-sync is free. A changed
deck writes a new row rather than overwriting, so a student who read a note
before the professor edited the slides can still see what they read. Pre-warm
through the Batches API at 50% where the latency is acceptable.

**Term scope.** Pre-warm applies to the current term only, decided by
`termRank` in `lib/queries.ts` rather than by whichever course synced last.
Past-term lectures still generate **on request**, because a student revising in
week ten for a final on material from the previous quarter is a real person and
refusing them is a worse product than the cost is worth. What they do not get is
Syla speculatively writing four years of history the afternoon they sign up.

**Done when.** Opening a lecture twice bills once, re-syncing an unchanged
course bills nothing, and a fresh signup with eight terms of Canvas history
generates nothing it was not asked for.

**Depends on.** 4.1.

### 4.5 Metering and cost recording

**Intent.** Every generation writes what it cost, and the monthly ceiling is
enforced where the tokens are spent.

**Scope.** `notesPerMonth` from `plans.ts`, checked at the generation site, not
at the button. `noteHistory` caps what a free student can still open, newest
first, which is a wall on the archive rather than on the experience. Extend the
in-flight `usage_costs` table with a `notes` operation and write `cost_usd`,
`input_tokens`, `output_tokens` per row.

**Done when.** `pnpm costs` shows note spend per student alongside embed,
contextualise, and rerank.

**Depends on.** 4.1, and the uncommitted `usage_costs` work.

### 4.6 Generation states in the UI

**Intent.** A student can see a note being written.

**Scope.** `queued`, `writing`, `ready`, `degraded`, `failed` in the rail with
`.syla-glow-text` on the writing row, and in the reader with a real progress
state rather than a spinner. Poll or stream; do not block a request for thirty
seconds.

**Depends on.** 4.1, 1.1.

### 4.7 The retrieval gate

**Intent.** Prove that indexing generated notes does not degrade retrieval
before indexing them.

**Why.** This is the riskiest part of the feature. Generated notes restate the
slides in cleaner prose, and cleaner prose embeds better against a natural
language question than the professor's terse slide does. Retrieval quietly
preferring Syla's paraphrase over the professor's own words inverts the
authority model and breaks the promise that citations point at real course
material.

**Scope.** Chunk and embed notes at authority weight 0.9, below `slides` at 1.3.
Run `pnpm eval` before and after on the real corpus. Any nDCG or recall
regression outside tolerance blocks the merge. If it regresses and weighting
cannot fix it, ship notes as a reading surface only and keep them out of the
index.

**Done when.** The baseline is re-recorded with notes indexed and the gate is
green, or the decision to keep them out of the index is written down here.

**Depends on.** 4.1, 4.3.

### 4.8 Model bake-off

**Intent.** Settle Opus 5 versus Sonnet 5 with the eval harness rather than an
argument.

**Scope.** The same eight lectures through both, blind-ranked against the §0
standard in `NOTES.md`, recorded in `apps/web/evals/`. Cost is load-bearing:
Sonnet is roughly a third of Opus. The fused Plus pass stays on Opus regardless
of how this lands, because reconciling a transcript against slides is genuinely
harder reasoning.

**Done when.** The model constant has a comment naming the measurement that
chose it.

---

## PHASE 5 · STUDY MODE

Generated from the note, not the slides. The note is roughly 6k tokens of
already-distilled and already-validated content against roughly 80k for the
deck, so this is about ten times cheaper and strictly better input.

### 5.1 Quiz
Questions with the slide page each one tests, so a wrong answer links back to
the material. Much of this is already generated: `Quizzable` is written into
every concept at note time, which makes the first version close to free.

### 5.2 Flashcards
Front, back, and the page. Keyboard-driven, since this is used in a library at
midnight and not with a mouse.

### 5.3 Cheat sheet
One page, printable, `mustKnow` only, formulas rendered. This is the `cram`
layer taken to its conclusion and it may not need a model call at all.

### 5.4 Caching
`study_artifacts` keyed on `(note_id, kind)`, regenerable on request. Haiku 4.5
is likely sufficient and should be measured against Sonnet on the same eval.

### 5.5 Wrong answers become learning events
Write to `learning_events`. This is the first real producer for the learning
memory in `PRODUCT.md` §21, and it costs nothing to start recording now even
though nothing reads it yet. Same discipline as writing `changes` from day one.

**Depends on.** Phase 4.

---

## PHASE 6 · ASSIGNMENT WORKSPACE

`PRODUCT.md` §23. The goal is not to generate an answer. It is to eliminate
searching across tabs just to understand what the assignment requires.

### 6.1 Assignment detail
Instructions rendered from `description_html`, rubric from `rubric_json`, due
date, points, submission type, current status, Canvas link.

### 6.2 Relevant material
The lectures, readings, and slides this assignment draws on, pulled through the
existing retrieval pipeline scoped to the course, with citations. This is the
dashboard using its own retrieval layer, which is also the best available
smoke test of it.

### 6.3 Requirement checklist
Derived from the instructions and the rubric, each item citing the sentence it
came from. Checkable, stored per student. An unchecked requirement the night
before a deadline is the highest-value notification this product will ever send.

### 6.4 Hand off to the assistant
A button that opens ChatGPT or Claude with the course and assignment already
scoped. This is the product working as designed: the dashboard sets up the
context, the assistant does the reasoning.

---

## PHASE 7 · TRUST, CONTROL, PRIVACY

`PRODUCT.md` §35 says privacy is part of the product experience. Today it is a
static page and a delete button.

### 7.1 Settings shell
Profile, reading, privacy, data, plan. One route, tabbed, no modal settings.

### 7.2 Reading preferences
`NotePrefs` (voice, formal, depth) is in the schema, read at render, and has no
UI outside the reader. Surface it properly, and explain what each layer does,
because a preference nobody understands is a preference nobody sets.

### 7.3 Permissions per assistant · DEFERRED

Not built in this overhaul. Recorded so the reasoning survives.

A per-grant tool allowlist, enforced at dispatch in `lib/mcp/rpc.ts`, would let
a student give Claude materials but not grades. That is real control and §35
does promise it. It is deferred anyway, because the honest read is that thirteen
toggles is a settings screen nobody opens, and the anxiety it creates about a
connection that was fine is a cost with no matching benefit.

**What carries the control promise instead is 7.4.** Seeing exactly what left
the account is stronger than pre-authorising categories, because it is evidence
rather than a setting. Revocation already works and is already per-assistant.

**Revisit when** a real student asks for it, or when a source lands that is
genuinely more sensitive than coursework. Gmail would be that source, and it is
not in this overhaul either.

### 7.4 Retrieval activity log

**Intent.** What was asked, what came back, when, and by which assistant.

**Why.** This is the single strongest trust affordance available to this
product, and it costs almost nothing: `RETRIEVAL.md` §10 already logs every
production retrieval with its query, results, latency, and a meta record of
which stages actually ran. It is written and unread.

**Scope.** Reverse chronological, filterable by assistant and course, showing
the query, the passages returned with their citations, and the latency. A
student who can see exactly what left their account is a student who trusts the
connector.

**Done when.** Asking ChatGPT a question about ECON 10A produces a row here
within seconds, naming the passages it received.

### 7.5 Learning memory controls
Viewer, editor, and delete for `learning_events`. Transparent, editable,
permissioned, deletable, per §21. Ships before the memory is used, not after.

### 7.6 Data export
Everything Syla holds for this student as JSON plus a manifest of stored files.
Generated as a job, delivered as a download. Required by §35 and cheap.

### 7.7 Deletion, at every level
Artifact, note, course, account. Each states exactly what goes and what stays.
Account deletion already works; the rest do not exist.

---

## PHASE 8 · HEALTH AND RESOLUTION

Question 4 from §0. "Is Syla working" is currently answerable only by counting
materials and guessing.

### 8.1 Sync history
`sync_runs` rendered: when, which course, what counts, what warnings, and the
status. The in-flight fix that stops informational warnings marking a run
partial matters here, because this screen is where a student learns what yellow
means.

### 8.2 Failures with reasons and actions
Every artifact in `parse_status = failed` with why, and a button that retries.
Every chunk without an embedding, with a button that runs `/api/embed/run`.
An error a student cannot act on is decoration.

### 8.3 Coverage gaps
Courses with slide decks and no notes. Files skipped by mime type or size, with
the limit that skipped them. Courses paused by the plan's `activeCourses`
ceiling. Each one names the thing to do about it.

### 8.4 Usage and spend
The student-facing half of the in-flight `usage_costs` work: notes generated
this month against the ceiling, courses syncing against the ceiling, storage.
The `read own usage` RLS policy is already written for exactly this.

**Depends on.** 4.5.

---

## PHASE 9 · ONBOARDING AND MONEY

### 9.1 Rework `/connect`
Four steps with real progress: install the extension, sign in, pick classes,
connect an assistant. Each step knows whether it is done from server state, not
from a local flag, so closing the tab does not lose the flow.

**The measurement that matters** is install to first grounded answer.
`PLAN.md` §8 says if it exceeds five minutes the wedge is wrong. Instrument it.

### 9.2 Empty states that teach
A new account is the most common state a new student sees and currently the
least designed. Every zero state on every screen gets copy that explains what
will fill it and what to do now.

### 9.3 Upgrade prompts at the wall
Free tier hits `activeCourses`, `noteHistory`, `contextualRetrieval`, and
`maxFileMb`. Each is a place where the reason to pay is concrete and visible.
No pricing page interstitials anywhere else.

### 9.4 Stripe live
`docs/STRIPE_SETUP.md` is written and the three environment variables are not
set. Do test mode end to end, confirm the tier flips in the database rather than
in the UI, then go live.

---

## PHASE 10 · QUALITY GATES

### 10.1 Accessibility
Focus rings on navy, contrast against the aurora, keyboard paths through the
rail and the palette, `aria` on every disclosure and tab, and a real skip link.
Contrast is the specific risk of this brand: navy against ink is 1.07:1, which
is why `accent-ink` exists, and every use has to be checked rather than assumed.

### 10.2 Motion audit
Every animation added in this overhaul against the §0.6 contract, plus a pass
with reduced motion on.

### 10.3 Mobile
Every route at 390px. See 1.3.

### 10.4 Extend preflight
The 39 checks cover the server seams. Add: every route in §2 renders for a
seeded account, every new API enforces its plan limit, and note generation works
end to end on a fixture deck. Keep it hermetic. It creates and deletes its own
data and must never touch a real student's.

### 10.5 Design QA
A pass with fresh eyes against §3, screen by screen, looking for the specific
failures: inconsistent spacing, drifted radii, a card that became a glass, a
number without a source, an empty state that says nothing.

### 10.6 Reconcile the docs
Fold this document into `DASHBOARD.md` as v3, update `PRODUCT.md` §15 and §16 to
describe what was actually built, and record in `NOTES.md` what the model
bake-off decided. A plan document that outlives its own execution becomes a lie
about the system.

---

## 11. SEQUENCING

Phase 0 is a hard prerequisite for everything. After that:

```
0 ──┬── 1 ──┬── 2 ──────────────┐
    │       └── 3 ──┬───────────┤
    │               │           ├── 10
    ├── 4 ──┬── 5 ──┘           │
    │       └── 3.3             │
    ├── 6 ─────────────────────┤
    ├── 7 ─────────────────────┤
    ├── 8 ─────────────────────┤
    └── 9 ─────────────────────┘
```

**Decided: Phase 0, then Phase 4.** Primitives before anything that renders,
then the longest pole before the screens that display its output. Phase 4 is
server work with no shell dependency, so Phase 1 can move alongside it once
Phase 0 lands. Phase 3.3 and all of Phase 5 block on Phase 4.

If the whole thing cannot be built, the order that keeps the product coherent
is: 0, 4, 1, 2, 3, 7, 8, 9, 5, 6, 10. Phase 7 outranks Phase 5 because trust is
the moat and study tools are a feature.

---

## 12. EXPLICITLY NOT IN THIS OVERHAUL

Named so they do not creep in.

**No composer, no chat thread, no message list.** If the dashboard grows a
chatbox it becomes a worse ChatGPT, which is the exact failure `PRODUCT.md` §2
exists to prevent.

**No dark mode.** A real amount of token work over an aurora field, and nothing
about the beta is blocked on it.

**No fused Plus pipeline, no lecture recordings.** Phase 4 is the slides
pipeline only. Transcripts are `NOTES.md` §5 and a separate body of work.

**No math vision recovery.** `MATH.md` §5 is explicit that it should not be
built before it can be measured, and the eval harness now exists to measure it.
That is a follow-on, not part of this.

**No proactive notifications.** §22 is real product and it needs the health and
change surfaces here to exist first.

**No new LMS, no Gmail, no Drive.** Canvas through the extension is the bet.

**No mobile app.**

---

## 13. OPEN QUESTIONS

Do not present these as decided. Four questions that were here in the first
draft are now in §0.1 instead.

- Does grading-structure extraction (3.2) clear the accuracy bar? If it does
  not, that section shows nothing rather than a guess.
- Where does the retrieval activity log (7.4) live? Building it is decided.
  Whether it sits on the front page or behind Connections is a taste call to
  make once there is something real to look at, and it depends on whether the
  log reads as reassuring or as surveillance of the student's own studying.
- Does the density line in 2.2 ("3 deadlines in 48 hours") hold up on a light
  week? A student taking two classes may never see it fire, which makes it dead
  weight rather than the feature it is on a heavy week.
- What is the right pre-warm count? Two per course is modelled, not measured.
  The open rate that justifies it is an assumption until there is real usage.
- Does the note reader need a "regenerate" affordance, and what stops that from
  being an unbounded spend button?
