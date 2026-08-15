# HOW BACKGROUND SYNC WORKS FOR EVERYONE

Written 2026-08-15, after the ten-day outage taught us what silent failure
looks like, to answer one question precisely: what runs where, and why a
thousand students' syncs do not depend on any machine of ours.

---

## 1. THE MODEL: EVERY BROWSER IS ITS OWN SYNC WORKER

There is no central sync process. Each student's Chrome runs the extension's
service worker, which reads that student's Canvas through that student's own
session and posts normalized results to the server. The founder's laptop is
one worker among many; turning it off changes nothing for anyone else.

This is forced, not chosen: Canvas session cookies never leave the device
(the privacy promise), so the only place a student's Canvas can be read is
the browser where they are signed in. The server's job is everything after
arrival — dedupe, parse, chunk, embed, retrieve.

What IS centralized: the schedule's *outcome*. Every worker reports why it
last did or did not sync (`reportSyncState`), the ops page renders the fleet,
and the daily cron emails a student whose coursework stopped arriving
(`lib/alerts.ts`, inert until `RESEND_API_KEY` is set).

## 2. THE FOUR WAKE TRIGGERS

MV3 kills the worker after ~30s idle; it is a series of event handlers, not
a daemon ([the platform's own guidance](https://blog.codercops.com/blog/chrome-extensions-manifest-v3-guide-2026/)).
Sync therefore hangs off four events, all registered at the top level of the
worker (listeners registered asynchronously miss the wake that fired them —
[chromium-extensions](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/k5upFLVnPqE)):

| trigger | covers |
|---|---|
| `chrome.alarms`, every 30 min | the ordinary clock; decision logic in schedule.js (jitter, quiet hours, plan floor) |
| browser startup | a laptop opened after a weekend |
| the popup's toggle / Sync now | a student who just asked |
| **a Canvas tab finishing a load** | missed alarms, and the one failure a clock can never fix: an expired session, which just fixed itself |

The visit trigger is debounced five minutes and still consults the
scheduler, so living in Canvas does not mean syncing on every page view.
Alarms additionally self-heal: any worker wake for any reason re-creates a
missing alarm, because alarms can vanish across updates and profile events.

## 3. THE FAILURE ENVELOPE, AND WHERE EACH FAILURE SURFACES

| failure | what happens | where it shows |
|---|---|---|
| Chrome not running | nothing syncs; by design | popup: "Next ~time" ages; alert email after the server notices staleness |
| Canvas session expired | 401, not retried, actionable warning | popup warning, badge "!", fleet page "signed out", next Canvas visit auto-recovers |
| Canvas throttles (429/5xx) | retried with Retry-After + jittered backoff, bounded | sync warnings per course |
| alarm missed / lost | self-heal on wake + visit trigger backstop | fleet page staleness |
| permission revoked in Chrome settings | auto-sync flips off, badge "!" | popup "Sync first"/state, fleet "permission revoked" |
| device revoked server-side | worker drops the dead token | fleet: device disappears |
| server down | attempt fails, reschedules forward, no retry storm | ops, and the attempt's error in lastRun |

The invariant: **no silent states.** Every refusal has a reason, the reason
reaches the popup and the server, and "working" is distinguishable from
"broken" from both sides. The ten-day outage happened because one code path
violated this; the fix included making the schedule speak
(`el.autosyncState`) so the next violation is visible in a day.

## 4. WHAT THIS CANNOT DO, HONESTLY

- **Sync with Chrome closed.** Impossible under the session model. The
  mitigation is cadence math: material staleness is bounded by however often
  the student opens their browser, and a student who never opens Chrome is
  not mid-coursework.
- **Sync on phones.** Chrome for Android runs no extensions. Retrieval
  still works everywhere ChatGPT does; only *collection* needs the desktop.
- **Beat an aggressive institutional session timeout.** Schools that expire
  sessions daily will see more "signed out" states; the visit trigger makes
  recovery automatic the next time the student opens Canvas.

## 5. THE DOCUMENTED ESCAPE HATCH, LATER

Canvas lets a *student* mint a personal access token in their own settings.
A student who pastes one into Syla would enable true server-side sync: no
browser, no extension, phones included. It is real, it is within the same
"student's own credentials, student-initiated" trust posture, and it is
deliberately not v1: it adds a stored-credential class the current design
proudly lacks, and the funnel cost of explaining token-minting is unknown.
If fleet data shows session expiry dominating the attention list, this is
the designed next move.

## 6. OPERATING IT

- Fleet health: `/ops` → Extension fleet (device count, auto-sync adoption,
  attention list with each browser's own stated reason).
- One student: `devices.sync_state` in the database, or ask them to open the
  popup, which now narrates the schedule.
- Stale-course emails: cron daily → `dispatchSyncAlerts` → ledgered,
  cooldown-limited, unsubscribable. Requires `RESEND_API_KEY`.
