# CHROME WEB STORE SUBMISSION

Everything the dashboard asks for, answered. Copy the quoted text directly.

Build the package with `apps/extension/build.sh`. It refuses to produce a zip
containing a localhost reference or a plaintext HTTP host permission, because
both are review failures and both were present in the development tree.

---

## 1. WHAT THE POLICIES ACTUALLY REQUIRE

Four policies decide whether this passes. Each is answered below.

| policy | requirement | our position |
|---|---|---|
| **Single purpose** | one narrow, easily understood purpose | connect a student's own Canvas coursework to the AI assistant they already use |
| **Permissions** | request no more than the purpose needs, justify each | four permissions, one required Syla origin, and one optional Canvas origin at runtime |
| **User data privacy** | privacy policy, disclosure, secure transmission | policy published, HTTPS only, encrypted at rest |
| **Limited use** | use data only as disclosed, no ads, no sale, no human reading | stated in policy and enforced in code |

Manifest V3 forbids remotely hosted code outright. We execute none: every
script is packaged, and the injected collector is a file in the extension.

---

## 2. STORE LISTING

**Name**

> Syla for Canvas

**Short description** (132 char limit)

> Connect your Canvas courses to ChatGPT so it can answer using
> your real lectures, assignments, and deadlines.

**Detailed description**

> Syla connects your real coursework to the AI assistant you already use.
>
> Instead of uploading the same lecture slides over and over and re-explaining
> your class from scratch, connect Canvas once. Syla builds a searchable index
> of each course from your lectures, readings, assignments, announcements, and
> syllabus, and makes it available to ChatGPT when you ask.
>
> Ask what a concept means and get an answer from your professor's own slides,
> with the file and page number. Ask what changed and get the announcement.
> Ask what to study and get the relevant course sources.
>
> HOW IT WORKS
> 1. Create a Syla account
> 2. Install this extension and sign in
> 3. Choose which classes to connect
> 4. Connect Syla to ChatGPT
>
> WHAT IT NEVER DOES
> - Never asks for or receives your Canvas password
> - Never reads outside Canvas. Background access happens only if you enable
>   automatic sync for your Canvas site
> - Never writes to Canvas: no submissions, posts, or changes
> - Never sells your data or uses it for advertising
>
> Syla reads Canvas through the session already in your browser, which is why
> it works at any school without your university needing to approve anything.
>
> Syla is not affiliated with or endorsed by Instructure, Canvas, or OpenAI.

**Category**: Productivity
**Language**: English
**Support email**: founder@usesyla.app
**Homepage**: https://usesyla.app

---

## 3. PRIVACY TAB

### Single purpose

> Syla for Canvas has a single purpose: to read a student's own Canvas
> coursework, with their explicit selection of which courses, and make it
> available to the AI assistant they have connected to their Syla account.
>
> Every permission exists to serve that one function. The extension does not
> modify Canvas, does not act on any other website, and has no secondary
> feature.

### Permission justifications

**`activeTab`**

> Syla reads course data from Canvas using Canvas's own API, from the tab the
> student is viewing. activeTab grants access only to that tab and only after
> the student clicks the Syla toolbar icon, which is the narrowest permission
> that allows this. It is used in preference to a broad Canvas host permission
> precisely because Canvas is hosted on a different domain at every university,
> and requesting all of them would grant far more access than the feature needs.

**`scripting`**

> Required to run Syla's bundled collector in the Canvas tab the student
> activated. The collector calls Canvas's own /api/v1 endpoints using the
> session the student already has, then returns the course data to the
> extension. All injected code ships inside the package; no remote code is
> fetched or executed.

**`storage`**

> Stores the student's device token and their selection of which courses to
> sync. Both must persist between sessions so the extension does not ask them
> to sign in and re-pick classes every time. No course content is stored here.

**`alarms`**

> Completes a sign-in that was interrupted when the popup closed, and will run
> periodic background syncs so course material stays current. Chrome destroys
> the popup when it loses focus, so without a scheduled task a sign-in started
> in the popup could never finish.

**Host permission: `https://usesyla.app/*`**

> Syla's own backend. The extension sends collected course data to this origin
> and reads the student's account status from it. No Canvas host permission is
> granted at install; Canvas is reached through activeTab.
>
> One required origin only: the canonical custom domain. Deployment aliases do
> not belong in the manifest because they would expand access without adding a
> student-facing capability.

**Optional host permission: `https://*/*`**

> Not granted at install, and not required to use the extension. It is
> requested at runtime, from a click, for one origin only: the student's own
> Canvas, which they choose by turning on "Keep my classes up to date
> automatically".
>
> It is needed because Chrome's activeTab permission only grants access after
> the student clicks the toolbar icon. A scheduled background sync has no such
> click, so without a host permission for their Canvas there is no way to keep
> course material current, and material goes stale within a week.
>
> Background sync reads at most a handful of times a day, spread across a four
> to six hour window and paused overnight. It makes about seventeen read-only
> API requests per run and downloads nothing that has not changed.
>
> The pattern is broad because Canvas is self-hosted at a different domain by
> every university, so the set of possible origins cannot be enumerated in
> advance. Only the single origin the student selects is ever granted, and
> turning the feature off calls permissions.remove to hand it back.

### Remote code

> No. This extension does not execute remotely hosted code. All JavaScript is
> included in the package. The scripting API injects files shipped inside the
> extension, never code fetched at runtime.

### Data usage disclosures

Check exactly these, and no others:

| category | check | why |
|---|---|---|
| Personally identifiable information | **yes** | email address, and the student's name as it appears in Canvas |
| Website content | **yes** | course pages, announcements, and files read from Canvas |
| Health information | no | |
| Financial and payment information | no | not handled by the extension |
| Authentication information | **no** | Syla never collects passwords or authentication cookies. The Canvas session stays in the browser and is never transmitted. |
| Personal communications | no | course announcements are class-wide instructor broadcasts, not private correspondence. **Revisit before shipping Gmail ingestion**, which would change this answer. |
| Location | no | |
| Web history | no | only the selected Canvas origin is read; optional background access is disclosed and granted separately |
| User activity | no | no clicks, keystrokes, or mouse tracking |

### Certifications

All three can be certified truthfully:

- **Not being sold to third parties.** Correct: no sale, no data brokers, no ad platforms.
- **Not being used or transferred for purposes unrelated to the single purpose.** Correct: course data is used only to answer the student's questions about their courses.
- **Not being used or transferred to determine creditworthiness or for lending.** Correct.

### Privacy policy URL

> https://usesyla.app/privacy

---

## 4. WHAT WOULD HAVE FAILED REVIEW

Recorded so the same mistakes are not reintroduced.

**A plaintext HTTP host permission.** The development manifest requested
`http://localhost:3000/*`. That is simultaneously an over-broad permission and
a violation of the requirement that user data travel over secure connections.
`build.sh` now refuses to package if any `http://` host permission is present.

**No icons.** The listing cannot be completed without 128px, and a missing icon
reads as an unfinished submission.

**A generic description.** "Connects your Canvas courses to the AI you already
use" does not establish a single purpose to a reviewer who has never seen the
product. The description now states what is read, what is never touched, and
why the design requires the permissions it asks for.

---

## 5. BEFORE SUBMITTING

- [ ] Register a Chrome Web Store developer account (one-time $5 fee)
- [ ] Run `apps/extension/build.sh` and upload the zip it produces
- [ ] Verify https://usesyla.app/privacy loads publicly
- [ ] Screenshots: 1280x800 or 640x400. Show the picker, a sync, and a grounded
      answer inside ChatGPT. The answer-in-ChatGPT shot is the one that explains
      the product; lead with it.
- [ ] Choose visibility. **Unlisted** fits a private beta: installable by link,
      not surfaced in search, and still fully reviewed.

## 6. AFTER APPROVAL

Set `NEXT_PUBLIC_EXTENSION_URL` to the store listing URL and redeploy.

`/connect` reads it at build time. While it is unset the page tells students
the listing is in review and that an install link is coming by email, and
keeps the sideload steps in a collapsed block for whoever is running it early.
Once set, step 1 becomes a single **Add Syla to Chrome** button. Nothing else
about onboarding changes, so this is the only switch to flip.

```bash
vercel env add NEXT_PUBLIC_EXTENSION_URL production
```

Expect extra scrutiny. An extension that reads educational records and
transmits them off-device is exactly the profile reviewers slow down on, and
the honest answer to every question is already written above.
