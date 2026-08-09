# SYLA — DASHBOARD IA AND UI

Status: v0, written 2026-08-02. **Partly superseded, 2026-08-03.**

- `docs/PRODUCT.md` is what Syla is. Canonical.
- **`docs/SURFACE.md` is how it looks. Canonical, and it replaces §5 below.**
- `docs/NOTES.md` is the lecture-notes engine that fills this UI with content.
- `docs/OVERHAUL.md` is the build log for what shipped against this document.
- This document is still right about the *information architecture*: the rail is
  the semester, the reader is a document, there is no composer.

**What changed underneath it.** §5 described a cool blue palette, cards as the
default surface, and no dark mode. All three are now wrong: the ground is warm
paper, lists have no containers, titles are set in a serif, and the theme
follows the operating system. Read `SURFACE.md` for the visual system and treat
§5 here as history.

The dashboard is not a chat app and does not get a composer. It borrows
ChatGPT's *shell* (a persistent left rail of navigable content, a document-width
reading pane) because that shell is already in every student's muscle memory,
and points it at classes and lectures instead of conversations.

---

## 1. THE ONE DECISION THIS DOCUMENT MAKES

**The sidebar's primary content is the semester, not the app's features.**

Today the rail holds three nav tabs (Semester, Courses, Connections). That is a
settings menu wearing a sidebar. In v2 the rail holds the student's actual
academic life: this term, each class, each lecture with notes. Navigation
between features drops to a thin strip at the bottom.

The test: a student opens Syla and, without clicking anything, can see every
class they are taking and every lecture Syla has notes for. If they have to
navigate to find their own semester, the IA is wrong.

---

## 2. SHELL

```
┌──────────────────────────┬──────────────────────────────────────────────┐
│ RAIL (252px, collapsible)│ READER                                       │
│                          │                                              │
│  Syla            ‹       │   ECON 101 · Lecture 9 · Feb 14              │
│  ┌────────────────────┐  │   ─────────────────────────────────          │
│  │ Search classes...  │  │   Substitution and Income Effects            │
│  └────────────────────┘  │                                              │
│                          │   One-line summary in ink-soft.              │
│  SPRING 2026             │                                       ┌────┐ │
│  ▾ ● ECON 101         5  │   ## What this lecture establishes    │ ON │ │
│      Lecture 9  Feb 14   │   Body text. Formulas render inline.  │ TH │ │
│      Lecture 8  Feb 12   │   Every section carries its slide.    │ IS │ │
│      Lecture 7  Feb 7    │                                       │ PA │ │
│      + 12 more           │   > Definition callout                │ GE │ │
│  ▸ ● STAT 210        3  │                                       └────┘ │
│  ▸ ● CS 210            0  │                                              │
│                          │   [Quiz me]  [Flashcards]  [Cheat sheet]     │
│  ▸ Previous terms        │                                              │
│                          │                                              │
│  ─────────────────────   │                                              │
│  Semester  Connections   │                                              │
│  ┌────────────────────┐  │                                              │
│  │ MK  you@university.edu  │  │                                              │
│  └────────────────────┘  │                                              │
└──────────────────────────┴──────────────────────────────────────────────┘
```

Three zones, in priority order:

**Rail.** Term header, course disclosures, lecture lists, feature strip,
account card. Collapses to 60px (icon rail) with the existing motion.

**Reader.** Document width (`max-w-[46rem]`), not the current `max-w-4xl`
card grid. Notes are prose and want a measure, not a dashboard.

**Outline rail.** Sticky, right side, appears above 1280px. The note's own
sections, concepts, and formulas as jump links. On Plus, transcript timestamps.
Below 1280px it collapses into a "Contents" disclosure above the note body.

---

## 3. RAIL SPECIFICATION

### 3.1 Term divider

```
SPRING 2026                                                    ⌄
```

`.label-mono`, with a `.rule-fade` under it. Clicking opens a term switcher
when more than one term exists. Terms come from `semesters`; courses with a
null `semester_id` group under "Unsorted" rather than disappearing.

Past terms live in a single collapsed "Previous terms" disclosure at the
bottom of the list. A student taking four classes should see four rows, not
four plus everything they took last year.

### 3.2 Course disclosure

```
▾ ● ECON 101                                                   5
    Lecture 9 — Substitution and Income Effects        Feb 14
    Lecture 8 — Consumer Choice                        Feb 12
    ⋯ Writing notes                                            ← generating
    + 12 more
▸ ● STAT 210                                                  3
```

- **Disclosure state persists** in `localStorage` per course id. Reopening the
  app should not re-collapse the class the student was reading.
- **The dot is the course's color.** Deterministic from the course id so it is
  stable across devices and needs no column. See §5.
- **The count is notes available**, not materials. Materials is a number for
  the course page; the rail is about what there is to *read*.
- **Default expansion**: the course containing the active route, plus the most
  recently synced course when nothing is active. Everything else starts
  collapsed. Five expanded courses is a wall of text.
- **Truncation**: 6 lectures, then `+ N more` which expands in place. Never
  navigate to show a list.
- **Generating rows** render with `.syla-glow-text` and are not clickable. The
  student sees notes being written rather than a class that looks empty.
- **A course with zero notes** still shows its row, and expanding it shows one
  line explaining why (not synced yet / no slides found / free-tier limit).
  An empty disclosure that says nothing reads as broken.

### 3.3 Search

A single input at the top of the rail, filtering courses and lecture titles
client-side. Not semantic search: that lives in the assistant. This is
"where is the regularization lecture" answered in one keystroke.

Filtering auto-expands matching courses and restores prior disclosure state on
clear.

### 3.4 Feature strip

Semester, Connections, and (when relevant) Connect drop to a compact icon+label
row above the account card. They are visited weekly at most; the semester is
visited every session.

### 3.5 Account card

Ported from the Kali console: a `.card` with initials, email, tier chip, and an
icon row (settings, billing, sign out). Replaces today's inline sign-out button.

---

## 4. READER SPECIFICATION

See `docs/NOTES.md` §7 for the note document structure. UI rules:

**Header block.** Course chip (colored dot + code), lecture number, date,
source link to Canvas, and a provenance line: `Generated from 42 slides ·
Opus 5 · Feb 14`. Provenance is not decoration. A student reading AI-written
notes about their own exam needs to know what it was made from, and it is the
same trust discipline as retrieval citations.

**Body.** Rendered from the structured note, not from a markdown blob. Section
headings, prose, inline and display math, and typed callouts:

| Callout | Border | Use |
|---|---|---|
| Definition | `--color-accent` | A term the professor defined |
| Formula | `--color-cyan-deep` | Named equation with its variable table |
| Professor's example | `--color-azure-deep` | A worked example from the deck |
| Common mistake | amber | Where students go wrong |
| Said in lecture | `--color-sky-deep` | Plus only: spoken, never on a slide |

**Slide citations.** Every section and callout carries the slide pages it came
from, rendered as a quiet `p14` chip that links to the source PDF at that page.
This is the single most important trust affordance on the page. Notes without
provenance are a hallucination surface; notes with it are a study aid.

**Math.** `remark-math` + `rehype-katex`, KaTeX CSS imported once in the app
layout. Rendered server-side so there is no client math bundle and no layout
shift when equations resolve.

**Study actions.** A pinned row at the bottom of the reader: Quiz me,
Flashcards, Cheat sheet. Each generates on demand from the note (not from the
slides), caches, and opens in the reader. Free tier sees them disabled with the
reason, never hidden.

**Loading.** `loading.tsx` for the lecture route, built from the existing
`Skeleton` primitives. Header renders for real (course, lecture number, and
date are known from the rail); only the body ghosts.

---

## 5. VISUAL SYSTEM — SUPERSEDED

> Kept for the reasoning, not the values. `docs/SURFACE.md` is the current
> visual system. Course colours (below) survive unchanged; everything about the
> palette, cards, and dark mode does not.

Inherits `apps/web/src/app/globals.css` unchanged. Three additions.

**Brand.** Syla's colour is navy **#061A3B**, and it is the fixed point the rest
of the system derives from. It fills, borders, and marks. It cannot carry
interactive text: against the ink we set body copy in it measures 1.07:1, so a
navy link inside a paragraph is the paragraph. Links use the lifted navy
`accent-ink` (#1B4A8F) and deepen into the brand on hover. Full rule in
`apps/web/AGENTS.md`.

**Course colors.** The palette today is monochrome blue, which is coherent but
makes five courses in a rail indistinguishable. Add a six-hue accent set
derived from the existing tokens (sky, azure, cyan, plus three: violet, teal,
amber) at the same saturation and lightness, so the rail stays calm. Assigned
by `hash(course.id) % 6`. Used only as a 6px dot and a 2px left edge on the
active lecture row. Never as a fill: fills would fight the aurora field.

**Reader typography.** Body at 15.5px / 1.72, measure capped at 46rem. Headings
in Hanken at the existing tracking. `.label-mono` (Inter) for slide chips,
dates, and metadata. This is the one surface in the app that is read rather
than scanned, and it should feel like a document, not a card.

**Callout treatment.** 3px left border in the callout's hue, `--color-card`
background, no shadow. Callouts sit inside the reading column and must not
read as floating cards.

Glass stays a garnish: rail and outline are opaque `--color-sidebar` and
`--color-canvas`. Glass on a scrolling document is nausea.

---

## 6. ROUTES

```
/                                  Semester (dashboard, unchanged in shape)
/courses/[id]                      Course overview
/courses/[id]/lectures/[noteId]    The note reader          ← new
/courses/[id]/lectures/[noteId]/quiz        Study mode      ← new
/courses/[id]/lectures/[noteId]/flashcards                  ← new
/connections                       Connections
/connect                           Setup
```

Notes are addressed by note id rather than artifact id so a re-generated note
keeps a stable URL and a re-synced deck does not orphan a shared link.

Every new route gets a `loading.tsx`. A `loading.tsx` covers its own segment
and every child segment without one, so the lecture route must have its own or
it inherits the course shell and flashes the wrong page.

---

## 7. WHAT THIS IS NOT

No composer, no chat thread, no message list. The assistant lives in ChatGPT
and Claude. If the dashboard grows a chatbox it becomes a worse ChatGPT, which
is the exact failure `docs/PRODUCT.md` §2 exists to prevent.

No infinite feed. The rail is bounded by the term.

~~No dark mode in v2.~~ **Reversed 2026-08-03.** The theme follows the operating
system, with a manual override in the account menu. The aurora moved to the
signed-out surfaces, which is what made it affordable. See `SURFACE.md` §5.
