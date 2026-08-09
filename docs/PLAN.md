# SYLA — BUILD PLAN

Status: v0, written 2026-07-31.

- `docs/PRODUCT.md` is what Syla is and why. Canonical.
- This document is how we build it.
- `docs/RETRIEVAL.md` is how retrieval works, adapted from gbrain.

---

## 0. DECISIONS LOCKED

| Decision | Choice | Why |
|---|---|---|
| LLM surface | Remote MCP server | One OAuth-protected server serves Claude connectors and ChatGPT connectors. Model-independent by construction, which is the whole thesis. |
| Canvas access | Chrome extension riding the student's own logged-in session | Institutional API keys are effectively unobtainable. The student already authenticated through SSO/Duo. We never see a password. |
| Extraction | Canvas's own `/api/v1/*` JSON, session-cookie authed | Canvas's frontend runs on these endpoints. Clean paginated JSON, stable across schools. DOM parsing only where no endpoint exists. |
| Stack | Next.js (App Router) on Vercel, Supabase Postgres + pgvector, Vercel Blob | One language, cheap, fast. Fluid Compute handles long ingestion jobs. |
| First milestone | 2-week demo: one real course, grounded answer citing a real lecture slide | The "find it in Lecture 8" moment is the one that sells the product. |

---

## 1. THE CORE INSIGHT WE ARE BETTING ON

Canvas ships a full REST API at `/api/v1/*` that its own web frontend consumes.
Those endpoints authenticate with the ordinary session cookie. No developer key,
no institutional approval, no personal access token.

So an extension running in a tab where the student is already logged in can call:

```
GET /api/v1/courses?enrollment_state=active&include[]=teachers&include[]=term
GET /api/v1/courses/:id/assignments?include[]=submission
GET /api/v1/courses/:id/announcements        (or /api/v1/announcements?context_codes[])
GET /api/v1/courses/:id/files
GET /api/v1/courses/:id/modules?include[]=items
GET /api/v1/courses/:id/pages
GET /api/v1/users/self/enrollments           (grades)
GET /api/v1/users/self/upcoming_events
```

and get exactly the structured data the product needs, in JSON, at every Canvas
school in the world.

**Day 1 must validate this hypothesis against a real student account before any
other code is written.** If session-authed `/api/v1` is blocked, the whole
ingestion strategy changes and we fall back to DOM extraction. Everything else in
this plan is downstream of that check.

---

## 2. ARCHITECTURE

Five planes. Keep them separable so any one can be replaced.

```
┌──────────────────────────────────────────────────────────────┐
│ COLLECTION            Chrome extension (MV3)                 │
│   Runs in student's session. Calls Canvas /api/v1.           │
│   Downloads course files. Ships normalized payloads to Syla. │
└───────────────────────────┬──────────────────────────────────┘
                            │ HTTPS, device-scoped token
┌───────────────────────────▼──────────────────────────────────┐
│ INGESTION             /api/ingest + background jobs          │
│   Dedupe, parse (PDF/PPTX/DOCX), chunk, embed, enrich        │
└───────────────────────────┬──────────────────────────────────┘
┌───────────────────────────▼──────────────────────────────────┐
│ STORAGE               Supabase Postgres + pgvector, Blob     │
│   Structured academic records AND semantic chunks            │
└───────────────────────────┬──────────────────────────────────┘
┌───────────────────────────▼──────────────────────────────────┐
│ INTELLIGENCE          Course scoping, hybrid retrieval,      │
│   ranking, citation assembly, learning memory                │
└───────────────────────────┬──────────────────────────────────┘
┌───────────────────────────▼──────────────────────────────────┐
│ EXPOSURE              Remote MCP server (/api/mcp)           │
│   + Next.js control plane UI                                 │
└──────────────────────────────────────────────────────────────┘
```

Repo layout:

```
syla/
  apps/
    web/          Next.js control plane + MCP server + ingest API
    extension/    MV3 Chrome extension, the Canvas collector
  packages/
    core/         shared zod schemas, Canvas normalizer, types
  supabase/
    migrations/   SQL schema
  docs/
```

The normalizer lives in `packages/core` and is imported by both the extension and
the server, so "what a Syla assignment looks like" is defined exactly once.

---

## 3. DATA MODEL

Structured records and semantic chunks are stored separately and deliberately.
Deadline and grade questions must be answered from rows, never from embeddings.

```
users            id, email, institution, canvas_base_url, created_at
devices          id, user_id, token_hash, last_seen_at, user_agent
semesters        id, user_id, name, starts_on, ends_on, is_active
courses          id, user_id, semester_id, canvas_course_id, code, name,
                 professor, term, canvas_url, brain_status, last_synced_at
artifacts        id, course_id, kind, title, source_url, canvas_id, blob_key,
                 content_hash, byte_size, mime, page_count, ingested_at,
                 parse_status
                 kind in (syllabus|slides|reading|assignment|announcement|
                          page|note|rubric|transcript|other)
assignments      id, course_id, canvas_id, title, description_html, due_at,
                 points_possible, submission_types, html_url, workflow_state,
                 submitted_at, score, grade, rubric_json, updated_at
announcements    id, course_id, canvas_id, title, body_html, posted_at,
                 author, html_url
events           id, course_id, kind, title, starts_at, ends_at, source_ref
chunks           id, artifact_id, course_id, user_id, ordinal, text,
                 embedding vector(1536), page, section, token_count
                 -- every retrieval filter lives on the row, not in the vector
concepts         id, course_id, name, definition, first_seen_artifact_id
learning_events  id, user_id, course_id, kind, concept_id, detail_json,
                 occurred_at
sync_runs        id, user_id, course_id, started_at, finished_at, status,
                 counts_json, error
changes          id, course_id, entity_type, entity_id, field, old, new,
                 detected_at, significance
```

Non-negotiables:
- Every `chunks` row carries `user_id` and `course_id`. Retrieval filters on both,
  always. Cross-user leakage is the one bug that kills the company.
- Row Level Security on every table, keyed to `user_id`.
- `content_hash` on artifacts so re-syncs are free and idempotent.
- The `changes` table is what powers "what changed in Canvas" and later the
  proactive layer. Write to it from day one even if nothing reads it yet.

---

## 4. THE EXTENSION (the hard, differentiated part)

MV3, minimal permissions, no remote code.

Responsibilities:
1. Detect the student's Canvas host (`*.instructure.com` plus school vanity
   domains such as `canvas.school.edu`).
2. Verify the session by hitting `/api/v1/users/self`.
3. Enumerate active courses, let the student pick which to connect.
4. Paginated pull of assignments, announcements, files, modules, pages, grades.
   Honor `Link: rel="next"` headers. Throttle to something polite (target 2 to 4
   requests/second, backoff on 403/429).
5. Download course files, hash them, upload only what Syla has not seen.
6. POST normalized payloads to `/api/ingest`.
7. Background re-sync on a `chrome.alarms` schedule when a Canvas session is live.

Design constraints:
- Never store the student's password. We do not have it and never ask.
- Never ship the raw session cookie off-device in v1. Collection happens in the
  browser; only normalized results leave.
- The extension is a dumb pipe with a normalizer. All intelligence stays server-side
  so it can improve without a Chrome Web Store review cycle.
- Ship a visible activity log in the popup. Trust is the product; a black box that
  reads your school account is the opposite of trust.

Known limits, stated honestly:
- Sync only runs when Chrome is open and a Canvas session is valid.
- Institutions with aggressive session timeouts will need periodic re-login.
- Some schools disable file downloads for certain content types.

---

## 5. INGESTION PIPELINE

```
payload → validate (zod) → dedupe by content_hash → upsert structured rows
       → diff against previous state → write `changes`
       → for files: parse → chunk → embed → store
       → mark sync_run complete
```

Parsers: PDF first (that is 80% of course material), then PPTX, DOCX, plain text.
OCR only when a PDF has no extractable text layer, because OCR is the expensive path.

Chunking that preserves citability: chunk within page boundaries, carry
`page` and `section` on every chunk, target roughly 800 tokens with overlap.
A chunk that cannot say where it came from is a chunk we cannot cite, and
uncitable context is the failure mode of every RAG-for-school product.

Embeddings: `text-embedding-3-small` at 1536 dims for cost, revisit later.
Extraction and classification run on a small model. Only synthesis-grade work
touches a frontier model.

---

## 6. MCP SURFACE

Mounted at `/api/mcp`. Tools, in build order:

Tier 1 (demo):
- `list_courses` — every connected course, ids and codes, so the model can scope
- `get_course_overview` — professor, schedule, grading breakdown, sync freshness
- `search_course_materials(course_id, query, ...)` — the core retrieval tool,
  returns passages with full citations
- `get_upcoming_assignments(course_id?|all, window)` — structured, never semantic
- `get_assignment_details(assignment_id)` — instructions, rubric, due date, status

Tier 2:
- `get_recent_announcements`, `get_grade_summary`, `get_exam_scope`,
  `get_semester_priorities`

Tier 3 (learning memory):
- `save_learning_event`, `record_student_mistake`, `get_student_weaknesses`

Every tool response returns citation objects, not prose blobs:

```json
{
  "passages": [{
    "text": "...",
    "citation": {
      "artifact": "Lecture 7 — Elasticity",
      "course": "ECON 101",
      "page": 18,
      "date": "2026-02-14",
      "url": "https://canvas.../files/12345"
    }
  }],
  "coverage": { "materials_indexed": 34, "last_synced": "2026-07-31T18:00:00Z" }
}
```

`coverage` matters: the model needs to know when Syla does not have something, so
it can say so instead of confabulating.

Auth: real OAuth 2.1 with dynamic client registration is what Claude and ChatGPT
connectors expect, and it is a genuine chunk of work. For the 2-week demo we ship
a per-user secret MCP URL (`/api/mcp/:token`), which both clients accept, and we
build proper OAuth immediately after. Flagging this as deliberate demo debt, not
an oversight.

---

## 7. TWO-WEEK SPRINT

**Day 1 is a go/no-go.** Everything after it assumes the answer is yes.

| Day | Work |
|---|---|
| 1 | Validate session-authed `/api/v1` against Matt's real Canvas. Enumerate courses, assignments, files. Record exact response shapes. Go/no-go. |
| 2 | Repo scaffold, Supabase project, schema + RLS migration, `packages/core` schemas |
| 3 | Extension skeleton: host detection, session check, course enumeration, popup UI |
| 4 | Extension: full paginated pull of assignments, announcements, files, modules |
| 5 | `/api/ingest`: validate, dedupe, upsert, write `changes`. Device tokens. |
| 6 | File download in extension, Blob upload, PDF parse |
| 7 | Chunk + embed pipeline, `chunks` table populated for one real course |
| 8 | Retrieval: hybrid semantic + keyword, course-scoped, citation assembly |
| 9 | MCP server at `/api/mcp`, tier-1 tools, secret-URL auth |
| 10 | Connect to Claude as a custom connector. First end-to-end grounded answer. |
| 11 | Control plane UI: connect flow, course list, sync status, source browser |
| 12 | Quality pass on retrieval. Ten real questions against a real course, measured. |
| 13 | Delete/disconnect controls, permission surface, error states |
| 14 | Demo recording. Ship to 3 to 5 real students. |

Demo success criterion, stated precisely: open Claude, ask a conceptual question
about a real course, get an answer that cites a specific page of a specific
lecture file that was never manually uploaded.

---

## 8. RISK REGISTER

| Risk | Severity | Mitigation |
|---|---|---|
| Session-authed `/api/v1` blocked at some schools | Critical | Day-1 validation. DOM fallback path designed but not built. |
| Chrome Web Store review rejects the extension | High | Minimal permissions, clear privacy policy, no remote code. Sideload for the demo, submit early. |
| Institutions treat this as unauthorized access | High | Student-initiated, student-session, student-owned data, read-only, no credential storage, honest rate limits. Get this framing right before any campus launch. |
| Sync only when Chrome is open | Medium | Honest in the UI. Revisit session-replay only if users demand it and trust is established. |
| Retrieval quality is mediocre | Medium | Build an eval set of 30 real questions per course by day 12. Measure, do not vibe. |
| MCP connector friction kills the magic moment | Medium | Measure real setup time. If it exceeds 5 minutes, the wedge is wrong. |
| Cost per student per month | Low early | Embed once, retrieve narrow. Track per-user cost from day one. |

---

## 9. EXPLICITLY NOT IN V1

Named so they do not creep in: native Syla chatbot, Gmail and Drive connectors,
Blackboard/Moodle/Brightspace, computer-use agent, lecture audio transcription,
proactive notifications, cross-course planning, learning memory, assignment
workspaces, mobile app, billing.

Learning memory in particular is where the long-term moat is, and it is still
correctly deferred. It is worthless until retrieval is good.

---

## 10. OPEN QUESTIONS

- Which campus is the concentrated launch market, and do we have real students there?
- What is the actual measured setup time, install to first grounded answer?
- Does the extension install requirement kill conversion, and by how much?
- Deadlines versus exam prep versus material search: which one do students return to weekly?
- What is the retention shape across a full semester, not a demo week?
