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
