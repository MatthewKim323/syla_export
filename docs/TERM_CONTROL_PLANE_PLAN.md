# SYLA TERM CONTROL PLANE PLAN

> Historical implementation plan. The academic-term architecture remains, but
> its one-time billing model was superseded on 2026-08-05 by the recurring
> subscription system documented in `docs/BILLING.md`.

Status: approved direction, written 2026-08-05.

This is the implementation plan for turning Syla into a focused academic control
plane. It replaces the monthly, semester-only assumptions in the current product
with school-aware academic terms and one-time term passes.

The existing architecture stays. ChatGPT remains the primary daily surface and
Syla continues to be invoked automatically when a class question needs it. The
web app manages academic state, changes, sources, connections, privacy, and
billing.

## 0. DECISIONS LOCKED

| Decision | Choice | Reason |
|---|---|---|
| Primary daily surface | ChatGPT | Automatic Syla invocation is already proven. Do not add a native chat or force a suggested prompt. |
| Home navigation label | `Quarter` or `Semester` | It reflects the student's school and current academic system. There is no `Now` label. |
| Academic system source | Confirmed profile data | School can prefill it, but the student confirms it. A purchase cannot silently redefine it. |
| Paid product | One-time term pass | Students buy access for the academic period they are currently in. No surprise summer renewal. |
| Launch prices | $15 Quarter Pass, $20 Semester Pass | Simple consumer pricing with room above measured variable cost. |
| Sidebar | ChatGPT, current term, Changes, active courses, previous terms, account | The rail manages context and state instead of becoming a document tree. |
| Search | Command palette | Remove the persistent sidebar search field. Keep `Cmd+K` for navigation and source lookup. |
| Course rows | One line with meaningful state only | Show unread changes or a connection failure. Do not show routine sync timestamps on every row. |
| Health | Remove from student navigation | Healthy state is quiet. Problems appear where the student can fix them, primarily Connections. |
| Operations | Operator-only | Internal jobs, queues, and failures never enter the student product. |
| Settings | Keep it | Account-level controls remain easy to find. |
| Previous terms | Collapsed and retrieval-excluded by default | Current coursework dominates. Archived context is available only when intentionally opened or requested. |
| Changes badge | Clears when Changes is intentionally opened | A home preview or background fetch cannot mark important changes as seen. |
| Pricing tiers | Free and Term Pass at launch | Do not launch Plus until fused notes have measured demand and measured cost. |

## 1. PRODUCT CONTRACT

Syla gives ChatGPT continuously updated knowledge of a student's school.

The control plane must answer four questions without recreating Canvas:

1. What academic period am I in?
2. What meaningfully changed?
3. What currently deserves attention?
4. What does Syla know, and where did it come from?

Every feature must improve the context delivered to the student's AI, explain
what Syla knows, or let the student control that context.

### Non-goals

- No native general-purpose chat.
- No giant calendar or generic task manager.
- No nested lecture and note tree in the sidebar.
- No notification inbox full of routine sync events.
- No separate student health or operations dashboard.
- No plan-selection question before Syla knows the student's school.
- No automatic subscription renewal at launch.

## 2. TARGET INFORMATION ARCHITECTURE

### Sidebar

```text
SYLA

[ Open in ChatGPT ]

Quarter                         or Semester
Changes                    3

COURSES
PSTAT 126                  2
ECON 10A
COMM 1
View all courses

Previous terms

--------------------------------

[ Account profile ]
```

Rules:

- `Quarter` and `Semester` both link to `/home`; only the display label changes.
- `Open in ChatGPT` opens ChatGPT directly when connected.
- If ChatGPT is not connected, the action becomes `Connect ChatGPT` and opens
  the relevant section of `/connections`.
- The CTA does not inject a prompt. ChatGPT already invokes Syla automatically
  for class-specific questions.
- The Changes count includes only meaningful unread changes from the current
  term.
- A course count includes only meaningful unread changes for that course.
- A sync failure replaces the count with a warning state and links to the
  repair action.
- `View all courses` appears when courses are hidden by the compact list or the
  student deliberately wants the full course index.
- Previous terms starts collapsed and keeps its state per browser.
- The collapsed desktop rail preserves icons and tooltips. The mobile sheet
  exposes the same actions in the same order.

### Account menu

```text
student@email.edu
Summer 2026 Quarter Pass

Manage plan
Settings
Connections
Help

Sign out
```

Free and expired accounts use `Free` and `Pass expired` instead of pretending
they own an active term. Privacy and data, appearance, notifications, account
profile, and data export live inside Settings.

### Routes

| Route | Role |
|---|---|
| `/home` | Ranked briefing for the current term |
| `/changes` | Complete meaningful change history with current-term default |
| `/courses` | All current and archived courses |
| `/courses/[id]` | Course overview and context health |
| `/courses/[id]/work` | Assignments, exams, and submission state |
| `/courses/[id]/changes` | Course-scoped change history |
| `/courses/[id]/materials` | Authoritative source browser |
| `/courses/[id]/lectures` | Secondary generated study artifacts |
| `/connections` | Academic sources, ChatGPT, sync status, and repair actions |
| `/settings` | Profile, school, academic system, privacy, appearance, notifications, and data |
| `/settings/plan` | Pass, exact access dates, receipts, renewal, and refund state |
| `/connect` | Resumable onboarding |
| `/ops` | Operator-only system diagnostics |

`/health` should redirect to `/connections` after all repair actions have moved.
Do not delete it until old links and bookmarks have had a deprecation window.

## 3. CURRENT TERM HOME

The home page is one ranked academic briefing, not separate generic feeds.

### Header

```text
Summer 2026
4 active courses, synced 6 minutes ago
```

The page title uses the actual Canvas term name. `Quarter` or `Semester` is the
navigation category, not a replacement for `Summer 2026`.

### Briefing order

1. Urgent changes that affect an upcoming obligation.
2. Upcoming work ranked by due date, grade weight when known, and submission
   state.
3. Newly available course material that is likely relevant now.
4. Connection or coverage problems that could make Syla's answers incomplete.

Each item must have a source, course, timestamp, and direct action. Routine
imports, unchanged records, and already-submitted work do not appear.

Suggested ChatGPT actions can appear after the briefing, but they are ordinary
links or buttons and never the primary navigation:

- What changed since yesterday?
- What should I work on first?
- Help me start the most urgent assignment.

## 4. ONBOARDING AND ACADEMIC PROFILE

The existing onboarding proves progress from real rows. Preserve that model and
add academic profile completion as the first durable step.

### Onboarding sequence

1. Create account.
2. Choose school from a searchable institution field or enter it manually.
3. Prefill `Quarter` or `Semester` when the institution is known.
4. Require the student to confirm the academic system.
5. Install and authenticate the extension.
6. Sync Canvas and select current classes.
7. Confirm the detected current term and its end date.
8. Connect ChatGPT.
9. Ask the first grounded class question.
10. Offer the matching term pass after Syla has demonstrated value.

### Rules

- School inference is a convenience, not an irreversible decision.
- Unknown institutions require an explicit quarter or semester choice.
- Changing school or academic system after purchase is allowed, but an active
  mismatched pass requires a support-safe conversion flow rather than silently
  changing access dates.
- The selected pass type comes from the confirmed profile. The checkout API
  never accepts a client-supplied price ID.
- The current term comes from Canvas term metadata when available and is
  confirmed by the student when dates are missing or ambiguous.
- Onboarding completion remains derived from durable evidence, not a mutable
  `completed` checkbox.

## 5. DATA MODEL

### Academic profile

Add an `academic_calendar` enum:

```text
quarter
semester
```

Add to `users`:

```text
academic_calendar       academic_calendar null
academic_calendar_source text null
academic_calendar_confirmed_at timestamptz null
institution_confirmed_at timestamptz null
```

Allowed sources are `institution_directory`, `canvas`, and `student`. The
student confirmation timestamp is required before checkout.

### Terms

The existing `semesters` table is empty and nothing writes to it. Rename it to
`academic_terms` before public billing makes the old name expensive to remove.
Rename `courses.semester_id` to `academic_term_id` in the same migration.

Extend academic terms with:

```text
source                 text not null default 'canvas'
source_term_id         text null
calendar               academic_calendar null
label                  text not null
starts_on              date null
ends_on                date null
status                 text not null
confirmed_at           timestamptz null
```

Status is `upcoming`, `current`, or `archived`. Enforce one current term per
user with a partial unique index. Keep the original Canvas label for display.

Extend the normalized course payload so Canvas sends the enrollment term ID,
start date, and end date. Upsert the academic term during ingest and attach the
course through `academic_term_id`. Stop parsing the current term from a display
string once this backfill is complete.

### Term passes

Add `term_passes` as the payment and entitlement ledger:

```text
id                         uuid primary key
user_id                    uuid not null
academic_term_id           uuid null
calendar                   academic_calendar not null
term_label                 text not null
status                     text not null
access_starts_at           timestamptz not null
access_ends_at             timestamptz not null
stripe_customer_id         text not null
stripe_checkout_session_id text unique not null
stripe_payment_intent_id   text unique null
stripe_price_id            text not null
amount_paid_cents          integer not null
currency                   text not null default 'usd'
created_at                 timestamptz not null
updated_at                 timestamptz not null
```

Status is `pending`, `active`, `refunded`, `disputed`, `expired`, or `revoked`.
The signed Stripe webhook is the only path that activates a pass.

Keep `users.tier` temporarily as the fast enforcement cache because every cost
gate already reads it. The pass ledger becomes canonical. A single entitlement
resolver updates the cache and `current_period_end` whenever pass state changes.
Rename `current_period_end` in application types to `access_ends_at`; retain the
database column until the monthly subscription code is fully removed.

### Read model for the shell

Replace the lecture-heavy `getRailTree()` payload with a compact shell query:

```text
account: academic calendar, pass label, pass state, ChatGPT connection
current term: id, label, dates, latest successful sync
courses: id, code, name, unread meaningful changes, sync repair state
changes: total unread meaningful changes
previous terms: id, label, course count
```

Counts must be computed in SQL or bounded aggregate queries. Do not fetch every
change or lecture note to count it in React.

## 6. BILLING

### Stripe catalog

Create one `Syla Term Pass` product with two one-time prices:

| Price | Amount | Checkout mode |
|---|---:|---|
| Quarter Pass | $15 USD | `payment` |
| Semester Pass | $20 USD | `payment` |

Environment variables:

```text
STRIPE_SECRET_KEY
STRIPE_QUARTER_PRICE_ID
STRIPE_SEMESTER_PRICE_ID
STRIPE_WEBHOOK_SECRET
```

### Checkout contract

- Server loads the authenticated user, confirmed academic calendar, and current
  academic term.
- Server maps the calendar to the matching environment price ID.
- Server creates or reuses one Stripe customer.
- Checkout uses `mode: payment` and allows promotion codes.
- Metadata contains the Syla user ID, academic term ID, calendar, and term label.
- Success redirect displays payment processing state but grants nothing.
- A user with an active overlapping pass gets `already_entitled`, not a second
  Checkout session.

### Access dates

- Start access immediately after the signed payment event succeeds.
- End access 14 days after the confirmed academic term end, covering finals and
  late grade changes.
- If Canvas supplies no reliable end date, require the student to confirm one
  before checkout.
- Show the exact access end date before payment and everywhere the plan appears.
- Renewal creates a new pass for the next confirmed term. It never extends the
  wrong term by a blind number of days.

### Webhook contract

- Verify the raw body and Stripe signature.
- Handle `checkout.session.completed`, asynchronous payment success/failure,
  refunds, and disputes.
- Insert or update by unique Checkout session ID so replay is idempotent.
- Verify amount, currency, price ID, calendar, user, and term before activation.
- Return 500 when a paid session cannot be matched to an account so Stripe
  retries and operations can alert.
- Refund and dispute events remove paid entitlement without deleting academic
  data.
- Record every transition for support and audit.

### Free plan

Free exists to prove Syla on one real course:

- 1 active synced course.
- 1 connected assistant.
- Twice-daily sync.
- Source-grounded retrieval with citations.
- Short change history.
- No cross-course intelligence.
- A small generated-note history, with the exact cap finalized from measured
  production cost before launch.

Term Pass unlocks all active courses, hourly sync, full-term change history,
cross-course intelligence, contextual retrieval, and learning memory. Paid
limits remain finite at the expensive generation choke points.

## 7. CHANGES

The existing change detector and salience model remain the foundation.

### Meaningful unread definition

A change is badge-worthy when it survives the current salience floor and belongs
to the current academic term. First imports do not count. Routine syncs do not
count. Submitted assignments are suppressed where appropriate.

### Read semantics

- Keep the account-level `changes_seen_at` high-water mark for the main badge.
- Add per-course acknowledgement only if product use proves students need
  independent course badges. Until then, compute course counts against the same
  account high-water mark.
- Update `changes_seen_at` only after `/changes` renders successfully from an
  intentional navigation.
- Home previews, API prefetches, sidebar renders, and extension polling never
  acknowledge changes.

### Changes page

- Default to current term and meaningful events.
- Group repeated edits to the same entity.
- Rank by salience, then recency.
- Filter by course, change kind, and date.
- Preserve direct links to Canvas or the Syla source.
- Explain empty states separately for no changes, no sync yet, and filters with
  no matches.

## 8. COURSE EXPERIENCE

Use the existing routes and make their hierarchy explicit:

- `Overview`: course identity, current work, important announcements, recent
  changes, rules from the syllabus, current coverage, and last successful sync.
- `Work`: assignments, exams, deadlines, submission state, and rubrics.
- `Changes`: course-scoped meaningful history.
- `Sources`: Canvas files, pages, readings, rubrics, syllabus, and future Drive
  or email sources.
- `Study`: generated notes, study guides, exam packets, formula sheets, and
  future study modes.

The display tab can say `Study` while the current `/lectures` route remains
during migration. Do not rename URLs until analytics and old links have been
checked.

Every course page includes an `Open in ChatGPT` action. ChatGPT receives no
forced prompt because Syla already auto-invokes for class-specific questions.
Where a deep link can preserve course intent without changing ChatGPT behavior,
include the course name in optional starter copy, not as a required tool scope.

## 9. CONNECTIONS, SETTINGS, AND HEALTH

### Connections

Group by purpose:

```text
Academic sources
Canvas
Gmail
Google Drive
Google Calendar

Use Syla inside
ChatGPT
Claude
```

Each connection shows connected account, permissions, last successful sync,
pause or resume, reconnect, and disconnect. A broken Canvas connection provides
the repair action that used to require visiting Health.

### Settings

- Profile: name, school, confirmed academic system, current term.
- Privacy and data: stored data, LLM disclosures, course exclusions, retention,
  export, and deletion.
- Appearance: system, light, dark.
- Notifications: meaningful change email preferences and digest frequency.
- Plan: pass, access end, receipt, renewal, and billing support.

Changing the academic system while a pass is active starts a guarded conversion
flow and records the reason. It cannot happen from a one-click dropdown.

### Health retirement

- Move student-actionable sync failures into Connections and affected course
  pages.
- Put detailed diagnostics behind an expandable support section.
- Keep aggregate operational health in `/ops` only.
- Redirect `/health` after parity is verified.

## 10. COMMAND PALETTE

`Cmd+K` replaces persistent sidebar search and supports:

- Open current term.
- Open Changes.
- Find a current or archived course.
- Find a source or generated study artifact.
- Open Settings or Connections.
- Open ChatGPT.
- Start or repair a sync where the extension supports it.

The palette reads the same academic system label as the sidebar. Remove the
hardcoded `Semester` destination.

## 11. IMPLEMENTATION TODO

### Phase 1: Canonical model

- [x] Add the academic calendar enum and confirmed profile fields.
- [x] Rename the unused semester schema to academic terms.
- [x] Extend the Canvas and Syla course schemas with term ID and term dates.
- [x] Upsert academic terms during ingest and attach every course.
- [x] Backfill existing courses from their Canvas term strings and mark
      ambiguous rows for confirmation.
- [x] Add term and profile RLS policies and indexes.
- [x] Add typed account and current-term queries.
- [ ] Add migration, schema, RLS, and ingest tests.

### Phase 2: Onboarding

- [ ] Add school search and manual school entry.
- [x] Add school-to-calendar inference with a small reviewed directory.
- [x] Require student confirmation of quarter or semester.
- [x] Add current-term and end-date confirmation for ambiguous Canvas data.
- [x] Make onboarding evidence include a confirmed profile.
- [ ] Add edit and guarded active-pass mismatch flows in Settings.
- [ ] Test known school, unknown school, manual correction, transfer, and missing
      Canvas term dates.

### Phase 3: Term-pass billing

- [x] Create the two one-time Stripe prices in test mode.
- [x] Add `term_passes` and billing-event audit storage.
- [x] Replace subscription Checkout with server-selected payment Checkout.
- [x] Replace subscription lifecycle logic with pass activation, refund,
      dispute, failure, and expiry logic.
- [x] Add the canonical entitlement resolver and temporary `users.tier` cache.
- [x] Replace the subscription portal UI with plan and receipt management.
- [x] Update pricing constants, landing pricing, account copy, and billing docs.
- [x] Add the daily expiry job.
- [ ] Add upcoming-renewal reminders after the notification channel is chosen.
- [ ] Test signatures, replay, wrong amount, wrong price, wrong user, wrong term,
      duplicate checkout, asynchronous payment, refund, dispute, and expiry.
- [ ] Run Stripe test clocks or equivalent date-boundary tests before live mode.

### Phase 4: Sidebar shell

- [x] Replace `CourseTree` with the compact active-course rail.
- [x] Add the dynamic Quarter or Semester navigation label.
- [x] Add the connected and disconnected ChatGPT CTA states.
- [x] Add Changes with meaningful unread count.
- [x] Add course-level counts and repair states.
- [x] Add View all courses and collapsed Previous terms.
- [x] Keep Settings in the account menu and show the actual pass label.
- [x] Preserve operator-only Operations without leaking it to students.
- [ ] Verify expanded desktop, collapsed desktop, mobile sheet, keyboard, focus,
      tooltip, loading, empty, and error states.

### Phase 5: Current term and Changes

- [x] Rebuild `/home` as the ranked current-term briefing.
- [x] Add `/changes` with intentional acknowledgement semantics.
- [x] Add current-term filters to briefing, changes, and course counts.
- [x] Exclude archived terms from default retrieval and cross-course planning.
- [x] Add explicit archived-term retrieval when the student names or selects it.
- [ ] Test first sync, second sync, corrected due date, repeated edits, submitted
      work, archived changes, and acknowledgement races.

### Phase 6: Course IA

- [x] Add the course Changes route and tab.
- [x] Reframe Materials as authoritative Sources in display copy.
- [x] Reframe Lectures and generated artifacts as Study.
- [ ] Put current work, announcements, changes, course rules, coverage, and sync
      state on Overview.
- [x] Add Open in ChatGPT to each course without requiring prompt injection.
- [x] Remove lecture and note nesting from every global navigation surface.

### Phase 7: Settings and Connections

- [x] Add profile and academic-system settings.
- [ ] Add Privacy and data, appearance, and notification sections inside
      Settings.
- [x] Add plan details and exact access dates.
- [x] Move every actionable health state into Connections or a course page.
- [ ] Add Help and billing support destinations before showing those menu rows.
- [x] Redirect `/health` only after feature parity.

### Phase 8: Search, copy, and cleanup

- [x] Expand `Cmd+K` into real navigation and source search.
- [x] Remove persistent sidebar search.
- [ ] Replace hardcoded semester-only copy across the app, metadata, privacy,
      landing page, emails, and extension.
- [ ] Use `term` when copy should be calendar-neutral.
- [ ] Remove monthly subscription code and stale environment variables after
      all active test subscriptions are resolved.
- [ ] Remove the temporary tier cache only if a measured resolver can replace it
      at every cost-bearing gate without latency or consistency regressions.

### Phase 9: Analytics and rollout

- [ ] Measure profile completion, Canvas connection, ChatGPT connection, first
      grounded answer, first meaningful change, Changes opens, checkout starts,
      pass purchases, renewal, expiry, and refunds.
- [ ] Measure time to first grounded answer and time to first caught change.
- [ ] Measure ChatGPT tool success separately from dashboard engagement.
- [ ] Measure variable cost per free student, quarter pass, and semester pass.
- [ ] Run the complete flow on Matt's live Summer 2026 quarter account first.
- [ ] Pilot with five students across at least one quarter school and one
      semester school.
- [ ] Turn on live Stripe only after test webhook replay and expiry checks pass.
- [ ] Review pricing after real conversion, retention, and cost data. Do not
      invent Plus before that evidence exists.

## 12. ACCEPTANCE CRITERIA

The rehaul is done when all of these are true:

1. A new student confirms their school and academic system before checkout.
2. A quarter student sees `Quarter` everywhere the navigation category appears;
   a semester student sees `Semester`.
3. The current Canvas term is a durable row with dates, not a parsed UI string.
4. The sidebar contains only ChatGPT, current term, Changes, active courses,
   previous terms, and account.
5. Asking a class-specific question in ChatGPT still invokes Syla automatically
   and returns grounded citations.
6. A meaningful second-sync change appears in the course count, main count,
   Changes page, and extension without routine import noise.
7. Opening home does not clear Changes. Intentionally opening Changes does.
8. Archived courses are available but excluded from default retrieval.
9. Quarter checkout charges exactly $15 and semester checkout exactly $20.
10. A signed, verified payment activates only the matching term pass.
11. Replayed webhooks cannot grant duplicate access or create duplicate passes.
12. Refunds, disputes, and expiration remove paid entitlement without deleting
    the student's academic data.
13. The account menu shows the real term pass and exact access end date.
14. Every student-actionable sync problem can be understood and repaired without
    visiting Health.
15. Desktop, collapsed rail, mobile, keyboard, loading, empty, and error states
    pass visual and functional QA.

## 13. EXECUTION ORDER

The dependency path is:

```text
academic profile
  -> durable academic terms
  -> term-pass entitlement
  -> compact shell query
  -> sidebar and account menu
  -> current-term briefing and Changes
  -> course IA
  -> settings and health retirement
  -> copy cleanup, analytics, and rollout
```

Do not start with the sidebar component. Without the profile, term, entitlement,
and unread-change read model behind it, the design would be a hardcoded demo and
would need to be rebuilt during billing.
