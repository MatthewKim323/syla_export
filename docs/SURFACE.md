# SYLA — SURFACE

Status: v0, written 2026-08-03. Supersedes `docs/DASHBOARD.md` §5 (visual system).

`docs/NOTES.md` §0 sets the bar for a lecture note as **"Granola quality"**. This
document takes that seriously as a *design* instruction and not only a content
one, because the two are the same instruction: Granola's notes read the way they
do partly because of what is written and partly because of the surface it is
written on.

---

## 1. WHAT GRANOLA ACTUALLY DOES

Read off the product, not off a moodboard.

**There are no cards.** A note in the list is an icon, a title, a byline, and a
timestamp on a bare background. No border, no radius, no shadow, no container.
Structure comes from spacing and alignment. The only rectangle on the page is
the calendar chip.

**Sections are bands, not headings with rules.** "Coming up" and "Yesterday" are
separated by a barely-perceptible change in background tone across the full
width. There is no divider line anywhere in the list.

**The page title is a serif, and it is large.** "Coming up" is set around 32px
in an editorial serif against an interface set in a grotesk. That single
contrast is most of the product's character.

**The sidebar is text.** No pills, no filled active states, no icon tiles. Two
items, a quiet group label, three folders. It recedes completely.

**Metadata is chips under the title.** `Today`, `Me`, `+ Add to folder` — small,
outlined, low-contrast, sitting directly beneath the note name.

**Structure is shown in the gutter.** Heading levels are marked with a muted `#`
in the left margin rather than by making the heading enormous. The body stays
calm and the hierarchy is still legible.

**Rows reveal actions on hover.** The folder suggestion with accept and reject
appears in place, on the row it applies to.

**Both themes are warm.** Light is paper, not white. Dark is a warm near-black,
not slate. Neither is neutral grey.

---

## 2. WHY THIS IS THE RIGHT REFERENCE AND LINEAR WAS NOT

Linear is a **write-heavy** tool for **hundreds of objects** that the user
**owns**. Its density exists because a triage session touches fifty issues.

Syla is **read-mostly**, over **five classes and twenty deadlines**, and the data
is **ingested** — Canvas owns the due date and Syla cannot change it. Linear's
best patterns (inline status editing, drag-to-restatus, a display-properties
popover) have almost nothing here to act on.

Granola is the same shape as Syla: a rail of notes grouped by time and folder, a
reading surface for one note, metadata as chips, and an AI that has already read
everything. It is the closest existing product to what `NOTES.md` describes.

---

## 3. WHAT SYLA TAKES

### 3.1 Kill the container

The single largest change. Today every list is `card p-5` or a `CardList` with
hairline dividers. Under this document a list row is a row: no border, no
divider, hover tint only.

Cards survive in exactly two places, both of which are genuinely objects rather
than rows: the note callouts (definition, formula, trap), which must read as
insets inside prose, and the stat tiles on Health.

### 3.1b Settings are rows, not boxes

The same rule, applied to the pages that were still ignoring it. Connections
and Settings wrapped every control in `card p-5`. Five of those stacked is a
filing cabinet, and the container carries nothing: it just makes each row look
like an object worth boxing.

The pattern is Notion's, because settings is the one surface Notion has
genuinely solved:

    Section title            15px semibold, ink, sentence case
    ────────────────────     hairline across the full measure
    Label            control 14px medium ink, control right-aligned
    Description              13px ink-soft under the label
    ────────────────────     hairline between rows only

`SettingSection` and `SettingRow` in `components/ui/Setting.tsx`. The rule under
the title is the container: it marks the group without enclosing it, which is
the whole difference between structure and a box.

Uppercase `label-mono` headings are for eyebrows above a page title, not for
section headings on a settings page. At 12px uppercase they read as metadata,
and a section heading is not metadata.

### 3.2 Sections become bands

`Section` stops emitting a `label-mono` heading over a bordered box. It emits a
quiet label and, where two sections need separating, a background tone shift
across the full width of the reading column. No rules.

### 3.3 A serif for anything that is a title

Page titles, course names, note titles, and lecture headings move to a serif.
Everything else — labels, metadata, chips, body copy, the rail — stays in the
existing grotesk.

This is the highest-leverage single change in the document. It costs one font
and it is what makes a study note look like a document rather than a dashboard.

### 3.4 The calendar chip

`FEB / 5` in a rounded tile is a better deadline marker than a weekday column,
and it is the one rectangle Granola allows itself. It goes on the deadline list
and on the note reader's date.

### 3.5 Hover-revealed row actions

Where Syla owns the data, the action appears on the row: generate a note,
exclude a material, pause a class. Everything else opens.

### 3.6 Structure in the gutter

The note reader marks section headings with a muted `#` in the left margin
rather than escalating type size. `NoteReader` currently sets every `h2` at 21px
semibold, which in a long note reads as six competing headlines.

---

### 3.7 The deck, in the dashboard

Granola's notes sit next to their source. Syla's citations pointed at Canvas,
which has no per-page anchor, so checking a claim about slide 14 meant landing
on slide 1 of a 40-page PDF in a new tab and losing the note.

The deck now opens in a panel beside the note, at the cited page. Serving it is
the delicate part: course files are private and must stay so, so ownership is
checked on the user-scoped client where RLS applies, and only then does the
admin client mint a short-lived signed URL. See `api/artifacts/[id]/file`.

---

## 4. WHAT SYLA DOES NOT TAKE

**The floating "Ask anything" composer. Decided 2026-08-03: not adopted.**
Granola has one; `PRODUCT.md` §2 is built on not having one. That is the fundamental product decision — Syla is not
a destination chatbot, the assistant lives in ChatGPT and Claude, and a chatbox
in the control plane makes it a worse version of the thing it connects to. This
is the one Granola pattern that is load-bearing for them and disqualifying for
us. Flagged, not adopted.

**The always-on recording indicator.** Syla does not record; the extension
collects captions the school already generated.

**Folder taxonomy.** Granola's folders are user-authored. Syla's grouping is the
semester, which is a fact rather than a preference.

---

## 5. COLOUR: SYSTEM, AND WARM

**Decided: the theme follows the operating system.** Not a toggle in settings
with a default, and not light-only. `prefers-color-scheme` drives it, with a
`data-theme` override reserved on the root element for a later manual switch.

This reverses `docs/OVERHAUL.md` §12, which deferred dark mode as "a real amount
of token work over an aurora field." Two things changed: the instruction, and
the aurora (§6).

### 5.1 The palette moves from cool to warm-neutral

Syla's canvas is `#F5F8FD`, a cool blue-white, and its ink carries a blue cast.
That was chosen deliberately when the Kali console's warm paper was set aside.

It moves back toward paper, though not all the way to Granola's warmth. The
brand navy `#061A3B` is a deeply cool colour and it stays fixed; setting it on a
strongly warm ground makes it read as a stain rather than as ink. A
near-achromatic warm neutral gives the paper quality without fighting the brand.

| | light | dark |
|---|---|---|
| canvas | `#FAF9F6` | `#191817` |
| sidebar | `#F3F1EC` | `#131211` |
| card | `#FFFFFF` | `#222120` |
| ink | `#1A1917` | `#F0EEE9` |
| accent | `#061A3B` | `#86A9E8` |

### 5.2 The accent inverts on dark

Navy at 1.07:1 against light ink is already the hardest constraint in this
system (`apps/web/AGENTS.md`). On a near-black ground it disappears entirely.
Dark mode therefore lifts the accent to `#86A9E8` — the same tone the ChatGPT
widget already uses for exactly this reason, so the rule is not new, only
applied in one more place.

### 5.3 Implementation shape

Tokens become two layers: a `@theme inline` block that maps Tailwind's names to
CSS variables, and variable definitions that flip under
`@media (prefers-color-scheme: dark)`.

This matters. The alternative is a `dark:` variant on every colour class in the
codebase, which is hundreds of edits and guarantees a surface that was missed.
With flipping variables, `bg-canvas` is correct in both themes and no component
knows a theme exists.

---

## 6. THE AURORA MOVES

The aurora is three soft blue lights over near-white, and it is the reason the
glass reads as glass. It is also the opposite of what §3.1 asks for: a gradient
field behind flat, borderless content makes the content look unfinished rather
than calm.

It moves to the **unauthenticated surfaces** — login, waitlist, consent, and the
pending screen — where there is no dense content to fight and a first impression
to make. Inside the app the canvas is flat.

Glass survives on the two things that genuinely float: the command palette and
the mobile rail sheet.

---

## 7. TYPE

| role | face | notes |
|---|---|---|
| Display | Newsreader | Page titles, course names, note titles, section headings in a note |
| Body | Hanken Grotesk | Unchanged. Interface, prose, everything not a title |
| Label | Inter | Unchanged. Uppercase eyebrows, metadata, numerics |

Newsreader has an optical-size axis, ships through `next/font`, and reads
editorial rather than academic-stuffy. It is a proposal, not a locked decision:
Source Serif 4 and Instrument Serif are the two alternatives worth trying, and
the choice should be made by looking at a real note rather than at a specimen.

---

## 8. WHAT THIS COSTS

Roughly, in order of size:

1. `globals.css` restructured to flipping variables, every token given a dark
   value: canvas, sidebar, surface-2, card, three inks, mute, two lines, three
   accents, six course hues, five callout borders, the equation background, the
   skeleton, the glow, the shadows.
2. `Card`, `CardList`, `CardRow`, and `Section` rewritten as flat primitives,
   and every screen that uses them re-read.
3. A serif added and applied to titles.
4. The aurora moved off the app shell and onto auth.
5. The calendar chip, and the deadline list rebuilt around it.
6. The note reader's heading treatment moved into the gutter.

Nothing here is risky. All of it is visible, which means all of it needs to be
looked at rather than trusted.

---

## 9. THE MARKETING SURFACE

Added 2026-08-08. Everything above this line is about the product. The landing
page had no written rules at all, and the audit that produced this section found
exactly the drift you would predict from that: two different ideas about where a
section starts, four pricing columns for one product, and three drawings too
faint to read.

### 9.1 Containers are allowed here, under one rule

§3.1 kills the container inside the product. The landing page is the exception,
and the exception has a boundary: **an artifact may carry product chrome when it
is depicting a product surface.** The ChatGPT window in the hero has a title bar
because a browser window has a title bar. The semester chart has a border
because in the product it is a panel. Those are drawings of screens, and
stripping the screen off them makes them drawings of nothing.

Everything that is not depicting a screen stays flat: sections, figure columns,
the pricing table, the change timeline. If a container is going on something,
the question to answer first is which product surface it is a picture of.

### 9.2 One rhythm, paid once

`BAND_BOTTOM` in `components/landing/Frame.tsx` is the page's only vertical
spacing value, and a section pays it **below itself only**.

This is the mistake worth recording, because it is easy to make twice. Every
section originally set its own `py-24 sm:py-32` and `Feature` added `py-20
sm:py-28` on top, so each boundary cost 256px: two sections both paying for the
same gap. The first attempt at a fix gave every section a symmetric `py-20`,
which was tidier and still double-counted, and bought back only 149px of 7,328.
Padding one side took the page to 6,715 desktop and 9,973 mobile with nothing
removed but air.

The full-bleed bands are the exception and have to be, because their own edges
are the boundary: the tinted proof strip and the dark honesty band pad both
sides. A section that follows one of them takes no rule, because a hairline a
few pixels under a hard edge reads as a mistake.

### 9.3 A section starts with a rule and its number

In that order, and the number **leads**. It used to render after the body copy,
which meant the ordering system the page is built on — a number is a claim that
somebody chose an order — was invisible until the section had already been read.

Two numbering scales, deliberately: `Fig 0.x` for the three steps in how it
works, `N.0` for the feature sections. Both are `label-fig`, so they read as one
system rather than two conventions.

### 9.4 Every artifact is built from product primitives

Already true and now written down, because it is the constraint that makes this
page honest: the semester chart computes share-of-grade the way
`packages/core/src/workload.ts` does, the citation chip resolves to a page
because that is what it does in the product, the change sentences are the shape
`changes.ts` emits. **Where the copy and the artifact disagree, the artifact
wins.** That is a limit on what the page is allowed to claim, and it is the point
of building them this way.

The three isometric figures are the one place the page draws rather than shows,
and they earn it by drawing *mechanism* rather than decoration: the gap between
FigConnect's two plates is "nothing passes but a read". They were nearly removed
in this pass for looking decorative. They were not decorative, they were drawn at
0.22 to 0.75 opacity and could not be seen. Contrast was the defect. A drawing
that argues has to be visible enough to be read as an argument.

### 9.5 Pricing states the product once

Free and Pro, with Pro carrying its three billing cadences as a price row.

There were four columns: Free, Monthly, 3 months, 4 months. All three paid
columns resolve to the same `PLANS.pro`, so the same capability was written three
times, and because the same sentence three times reads as padding each column had
been reworded slightly. Cosmetic wording dressed as a feature ladder.

Two rules came out of it. **Prices are shown in a comparable unit**: $7.99,
$19.99 and $24.99 are three different units and in that order the best-value plan
looks like the most expensive one, so each cadence also states its per-month
equivalent and what it saves. And **plan labels are named for what a student
plans in** — Quarter and Semester, not 3 months and 4 months. `label` is display
only; Stripe is keyed by plan `id` server-side.

Still open, and not a design question: the ladder is $7.99 → $6.67 → $6.25 a
month. The longest plan saves 42 cents a month over the middle one, which is not
a reason to choose it. Changing that means changing live Stripe prices.

### 9.6 Nothing on this page names a real school

The page ran on one founder's real timetable: their university named in the
proof line, their actual course codes in every artifact, and their school email
domain in both sign-up placeholders. The artifacts now use a generic set (ECON 101, STAT 201,
CS 210) and the proof line says "Private beta" without naming where.

The same rule reaches past this page. Course codes and filenames in
`evals/qrels.json` are foreign keys into a real corpus, so they are generic in
the repository and mapped to the real ones through `EVAL_ALIASES` in a gitignored
`.env.local`; the corpus-backed preflights read `PREFLIGHT_EMAIL` rather than
carrying an address. A fixture label is never worth a real person's schedule.
