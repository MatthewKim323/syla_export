# HANDOFF

Written 2026-08-04, at the end of the dashboard overhaul. Read this before
picking anything up.

---

## 1. WHERE THINGS STAND

The control-plane redesign is **finished and deployed**. `docs/OVERHAUL.md` has
the phase-by-phase table; the short version is that everything about how the
dashboard looks and works shipped, and the three phases that did not are
product features rather than redesign work.

| doc | what it is |
|---|---|
| `docs/PRODUCT.md` | What Syla is. Canonical, unchanged. |
| `docs/SURFACE.md` | How it looks. Canonical as of this overhaul. |
| `docs/DASHBOARD.md` | The IA. Still right; its §5 visual system is superseded by SURFACE. |
| `docs/OVERHAUL.md` | Build log. Not a plan any more. |
| `docs/NOTES.md` | The lecture-notes engine. **Spec only — nothing implements it.** |
| `docs/RETRIEVAL.md` | Retrieval. Accurate, except §10's production log, which now genuinely exists. |

---

## 2. WHAT IS BLOCKED, AND ON WHAT

**The lecture-notes engine needs `ANTHROPIC_API_KEY`.** It is not set in Vercel
and there is no Anthropic client anywhere in the repo. Nothing writes a
`lecture_notes` row: the schema, the migration, the reader, the rail counts, and
the study-mode buttons all exist and point at a producer that was never built.
Do not start Phase 4 before the key exists, because none of it can be run.

**Stripe is three environment variables away.** `STRIPE_SECRET_KEY`,
`STRIPE_PRICE_ID`, `STRIPE_WEBHOOK_SECRET` are absent in production, so
`billingConfigured()` is false, the API returns 503, and the upgrade button says
billing is not switched on. The code is written and tested; see
`docs/STRIPE_SETUP.md`. This is a dashboard task, not an engineering one.

**The `toolchoice` eval fails on `main`.** It measures which tool a live model
picks, so it is nondeterministic and it was failing before this overhaul — six
failures on `main` against one on the branch that merged into it. Do not treat a
red run there as a regression without comparing against `main` first.

---

## 3. TWO LANES, AND WHY IT MATTERS

Two agent sessions worked this repo simultaneously. Git branches do **not**
isolate a working tree, so both were writing the same files until one moved to a
separate worktree. The split that emerged is worth keeping:

| lane | owns |
|---|---|
| engine | `lib/`, `api/`, retrieval, notes, study, memory, sources |
| control plane | `app/` routes, `components/`, the design system |

**Migration numbers collided twice** (`0018`, then `0020` and `0021` both
duplicated) because both sessions numbered against the same tree. If a second
session runs again: claim the number by creating the empty file the moment the
work starts.

---

## 4. VERIFIED VERSUS NOT

This distinction matters more than usual here, because a lot of this work is
visual and the agent that wrote it could not see it.

**Checked mechanically, against real output:**

- Every design token resolves to a light and a dark value — read out of the
  compiled stylesheet, not the source.
- Migrations `0023` and `0024` applied to the live database and verified there:
  `course_stats` returns the new columns over the real corpus (3 classes, 345
  materials, 4,673 chunks), `assistant_activity` has RLS on, the anon key gets an
  empty set from both, and an anon insert is refused with `42501`.
- Root `pnpm typecheck` clean. `next build` clean. Ten of eleven eval suites
  green; the eleventh is §2 above.
- Every route under `app/(app)` has a `loading.tsx`.
- Lint sits at 6 problems, all of which predate this work.

**Not verified: almost nothing was seen rendered.** The pages are behind auth
that a headless check cannot pass, and three rounds of visual bugs reached the
user as a result — a baseline gap, a clipped popover, and a set of dead menu
links. The dead links were caused by the fix for the clipped popover.

If you are doing UI work here, stand up a real browser first. It is the single
highest-value change to how this repo gets worked on.

---

## 5. THINGS TO BE SUSPICIOUS OF

**The slide viewer is the least-tested feature.** Citation chips open the deck
at a page using the browser's own PDF viewer and a `#page=` fragment. Chrome and
Firefox honour it; Safari's plugin is unreliable. If it lands on page 1 there,
the fallback is server-side page rendering, which is a much larger job.

**The install-to-first-answer metric drops values over 24 hours.** Not a bug: an
account older than the activity log measures "device created" against "first row
in a table that did not exist yet", which read as 4,487 minutes on the founding
account. A wrong measurement is worse than a missing one when its whole purpose
is a five-minute threshold.

**`--on-accent` exists because navy inverts.** The brand navy takes white text;
dark mode lifts the accent to `#86A9E8`, and white on that is unreadable. Never
write `text-white` on an accent fill — that was 64 hardcoded light-only colours
across 23 files before this overhaul swept them.

**The extension must be reloaded by hand** after any change to
`apps/extension/`. It is loaded unpacked, not from the Web Store.
