# What Syla emails, and when

Syla sends one kind of message. This is what it is, why it exists, and every
rule that governs whether it goes out.

## The failure it exists for

Syla's worst failure is silent. The extension stops running, material stops
arriving from Canvas, and the assistant keeps answering confidently from a copy
of the class that is two weeks old. Nothing errors. The dashboard still lists
the course. The student concludes Syla is wrong, which it is, and has no way to
learn why.

Everything below is the cost of noticing that. It is the only reason Syla has an
email sender at all, and the bar for adding a second kind of message should be
the same: a thing the student cannot otherwise find out, and can act on.

## The message

Two variants, decided per account, never per course.

| Kind | Sent when | Subject |
| --- | --- | --- |
| `sync_failed` | A course's `brain_status` is `error` | "A course did not finish syncing" |
| `sync_stale` | Nothing has arrived for a course in 7 days | "One of your classes has gone quiet" |

A failure outranks staleness when both are true, because "the last sync did not
finish" names a cause and "nothing has arrived in a week" only names a symptom.

The body names each affected course, worst first, says what the consequence is
(the assistant is still answering, from older material), and gives the one thing
that usually fixes it: open Canvas in the browser where Syla is installed.

**One message per account.** Three courses that went quiet for the same reason
are one problem and one fix. Three emails about it would read as a fault in
Syla rather than one it is reporting.

## Every rule that stops a send

In the order they are applied:

| Rule | Value | Why |
| --- | --- | --- |
| Grace period | 7 days | A course connected this morning has never synced, and that is not a fault. Without this, the first alert a student ever receives arrives right after signup, blaming them for something they have not had a chance to do. |
| Stale threshold | 7 days | The same seven days the Chrome Web Store permission justification claims. A different number here would put the product in disagreement with its own filing. |
| Abandonment cutoff | 60 days | Nothing legitimate goes two months with no new file, announcement, or moved deadline. A course that has is over. It also bounds the honest failure case: if the extension broke in week two, they have already had roughly eight emails, and a ninth is nagging. |
| Term scoping | current term | Nobody wants to hear in July that a course they finished in May stopped syncing. |
| Per-problem cooldown | 7 days | At most one message about the *same* problem per week. Keyed on the courses involved, so a second course breaking tomorrow still gets through. |
| Global floor | 1 day | At most one message about anything per day. Without it, the per-problem cooldown is a way to send five emails in an afternoon, each legitimately inside its own window. |
| Preference | `users.alerts_enabled` | Off means off. |
| Admission | `access_status = 'approved'` | An account that is not admitted is not emailed. |
| Address | RFC 2606 reserved domains refused | Every seeded test account is at `.invalid`. Enforced in the email layer, not the caller, because a guard the caller has to remember eventually is not remembered. |
| Provider | `RESEND_API_KEY` | Absent means the job does nothing at all rather than throwing. |
| Origin | `NEXT_PUBLIC_SITE_URL` | Absent means no working unsubscribe link can be built, so nothing is sent. An unsubscribe that 404s is worse than none: it reads as deliberate. |

## Why it is safe to run twice

The order is **decide → check the ledger → send → then record**.

Recording happens only after a provider confirms the send. If the provider is
unreachable nothing is written, and the next run tries again rather than
believing it already succeeded. If the send is skipped because nothing is
configured, nothing is written either — otherwise the first run in an
unconfigured environment would silently consume the cooldown and suppress the
real message a week later.

`notifications.sent_at` is written from the job's own clock rather than the
database's `now()`. Every cooldown is measured against that same clock, and a
job that records one instant while reasoning about another is silently wrong the
moment the two disagree.

## Unsubscribing

One URL, `/api/unsubscribe?token=…`, serving two callers:

- **POST** from Gmail and Apple Mail, honouring `List-Unsubscribe-Post`. Returns
  200 and nothing else; nobody is watching.
- **GET** from a person clicking the link. Same effect, then redirected to a
  page that says what happened and offers to undo it.

The token is per-user, unguessable, and **stable**. Rotating it on use would
break the unsubscribe link in every message already sitting in that student's
archive, which is exactly the set they are most likely to act on.

Both `List-Unsubscribe` and `List-Unsubscribe-Post` headers are set on every
message. Mailbox providers increasingly treat their absence as a spam signal,
and a student should never have to reply to a robot to make it stop.

The same preference is editable at **Settings → Sync alerts** for anyone signed
in.

## Setting it up

```bash
vercel env add RESEND_API_KEY production
```

Then verify `usesyla.app` as a sending domain in Resend (SPF and DKIM records).
Until both exist the job runs, decides nothing needs saying, and reports
`inert: "no_provider"` — which is also exactly what happens in CI and local
development, so nothing has to be mocked to keep tests from mailing people.

Mail comes from `alerts@usesyla.app` with `Reply-To: founder@usesyla.app`. A
real mailbox, not `no-reply@`: these messages tell a student something of theirs
is broken, and the honest response to that is often a question.

## Testing

```bash
pnpm --filter web eval:health    # thresholds and cooldown arithmetic, offline, in CI
pnpm --filter web eval:alerts    # dispatch against a real database
```

The integration suite injects delivery rather than sending, and refuses to run
vacuously: if dispatch reports itself inert, the run throws instead of letting
every assertion pass for the wrong reason. That guard was added after "an
unsubscribed student is not emailed" passed while nothing could be emailed to
anybody.

## Where the code is

| Concern | File |
| --- | --- |
| Thresholds, classification, cooldown arithmetic | `packages/core/src/health.ts` |
| Sending, and refusing to send | `apps/web/src/lib/email.ts` |
| Detection, rendering, dispatch | `apps/web/src/lib/alerts.ts` |
| Unsubscribe | `apps/web/src/app/api/unsubscribe/route.ts` |
| Confirmation page | `apps/web/src/app/unsubscribe/page.tsx` |
| Preference control | `apps/web/src/components/AlertsSwitch.tsx` |
| Ledger and preference columns | `supabase/migrations/0037_notifications.sql` |
