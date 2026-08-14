# CHATGPT CONNECTOR SUBMISSION

Everything the OpenAI submission asks for, answered once. The sibling of
`docs/CHROME_STORE.md`: copy the quoted text directly, and keep both documents
agreeing with what actually ships.

The connector is the product's front door — `docs/PLAN.md` locked ChatGPT as
the primary surface — so this listing is not marketing collateral, it is the
first thing a reviewer at OpenAI reads while holding the power to say no.

---

## 1. THE TECHNICAL FACTS REVIEWERS VERIFY

| field | value |
|---|---|
| MCP endpoint | `https://usesyla.app/api/mcp` |
| Transport | Streamable HTTP, JSON-RPC 2.0, protocol `2025-06-18` |
| Auth | OAuth 2.1 + PKCE (S256 only), dynamic client registration (RFC 7591) |
| Discovery | `https://usesyla.app/.well-known/oauth-protected-resource` |
| Scopes | `read` (legacy blanket); agent tokens carry finer scopes but are not part of the connector flow |
| Tools | 11, all read-only; none submits, posts, edits, or deletes anything |
| Privacy policy | `https://usesyla.app/privacy` |
| Terms | `https://usesyla.app/terms` |
| Support | `founder@usesyla.app` |

A reviewer pasting the endpoint into ChatGPT should reach consent with zero
configuration: the 401 challenge names the resource metadata, which names the
authorization server, which advertises registration, authorize, and token.
That chain is tested by `preflight` and must stay green.

## 2. LISTING COPY

**Name**

> Syla

**Short description**

> Your classes, inside ChatGPT. Syla connects your Canvas coursework so
> ChatGPT answers from your real lectures, assignments, and deadlines, with
> the file and page it came from.

**Long description**

> Syla is the academic context layer for the AI you already use.
>
> Connect your Canvas courses once through the Syla extension. Syla builds a
> searchable index of each class — lectures, readings, assignments,
> announcements, syllabus — and makes it available to ChatGPT when you ask.
>
> Ask what a concept means and get your professor's own slides, cited by file
> and page. Ask what is due and get the answer from Canvas records, never
> from a guess. Ask what changed and get the announcement.
>
> Every tool is read-only. Syla can see your coursework; it can never submit,
> post, or change anything, in Canvas or anywhere else.

## 3. THE DEMO ACCOUNT

Reviewers need a working account with real-shaped data. `pnpm --filter web
seed:demo` provisions it (three courses with colliding deadlines, so
cross-course tools have something true to say). Supply the reviewer:

- email: `demo@usesyla.app`
- password: set at seed time, never committed; store it in the submission
  form only
- The account holds Pro directly (no Stripe record), so the billing page
  explains itself rather than asking a reviewer to pay.

## 4. WHAT EACH TOOL DOES, IN REVIEWER LANGUAGE

Read-only, per-student, scope-checked on every call:

| tool | answers |
|---|---|
| `list_courses` | which classes are connected |
| `get_course_overview` | professor, schedule, sync freshness |
| `search_course_materials` | passages from the student's own files, cited |
| `get_upcoming_assignments` | due dates from Canvas records |
| `get_assignment` / `get_active_work` | one assignment, or the working set |
| `get_recent_announcements` | what the professor posted |
| `whats_changed` / `changes_since` | meaningful diffs since last look |
| `analyze_workload` | pressure across the term (Pro) |
| `get_exam_scope` equivalents | study-prep context |
| `recall_study_context` | what this student was working on (Pro) |

## 5. DATA HANDLING, STATED THE WAY REVIEWERS ASK IT

- Syla receives no Canvas password; the extension reads Canvas through the
  student's own session and sends normalized results only.
- ChatGPT receives only the passages relevant to the active question, never
  a bulk export; every response carries citations.
- Students can disconnect the assistant, delete a course, or delete the
  account (full cascade including stored files) from Settings at any time.
- Credentials at rest are SHA-256 hashes; a database dump contains no live
  tokens.
- No student data is sold or shared; the privacy policy is the contract.

## 6. PRE-SUBMISSION CHECKLIST

- [ ] `pnpm --filter web preflight -- --base=https://usesyla.app --i-know` green
- [ ] Fresh ChatGPT connect flow walked end to end with the demo account
- [ ] `seed:demo` re-run so demo deadlines are in the future
- [ ] Listing copy above matches the current tool surface (`lib/mcp/tools.ts`)
- [ ] Privacy/terms pages loading publicly (the `eval:public-paths` invariant)
