# Syla for Canvas

The collector. Runs in the student's own logged-in browser and reads Canvas
through the session they already have.

## Why it works this way

Canvas ships a full REST API at `/api/v1/*` that its own web frontend consumes,
and those endpoints authenticate with the ordinary session cookie. Institutional
developer keys are effectively unobtainable for a consumer product, so Syla does
not ask for one. Instead the extension makes first-party calls from a tab where
the student is already signed in.

Consequences worth stating plainly:

- Syla never receives a Canvas password.
- SSO, Duo, and MFA are already satisfied by the student before we run.
- It works at every Canvas school, not only ones that approved us.
- Sync only happens while Chrome is open with a live session.

## Load it (day-one validation)

1. Open `chrome://extensions`
2. Turn on **Developer mode**
3. **Load unpacked**, pick this directory
4. Open a tab where you are signed in to Canvas
5. Click the Syla icon, then **Check this Canvas**

## What the probe answers

Per active course, whether these endpoints respond and how many records they
return:

| Endpoint | Feeds |
|---|---|
| `users/self` | session is live |
| `courses` | course list, professor, term |
| `courses/:id/assignments` | deadlines, rubrics, submission status |
| `courses/:id/discussion_topics?only_announcements=true` | announcements, change detection |
| `courses/:id/files` | the lecture material that makes retrieval worth anything |
| `courses/:id/pages` | instructor-written course pages |
| `courses/:id/modules` | ordering and structure |

It also downloads one file to confirm file URLs actually resolve with session
auth, since that single fact decides whether the "find it in Lecture 8" demo is
possible.

**A `403` on `files` is common and not fatal.** Many schools restrict the course
Files tab while leaving modules and assignments readable, so files often have to
be reached through module items instead. The probe reports this per course rather
than failing the whole run.

## Status

This is the shipping collector. Course selection, paginated collection with
retry and backoff, content-hashed file upload, background sync via
`chrome.alarms`, the ChatGPT panel, and sign-out revocation all ship in the
store package built by `build.sh`. The probe described above survives as the
first thing the popup can run against an unfamiliar Canvas.
