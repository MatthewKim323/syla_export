# Building on Syla

Syla is an MCP server over the coursework a student has synced from Canvas. Any
agent that speaks MCP can read their classes, deadlines, assignments and course
material, with a credential the student issues and can revoke in one click.

This document is the reference. The student-facing version lives at
[`/docs/agents`](../apps/web/src/app/docs/agents/page.tsx); the two are meant to
agree, and the page is the one to update first when something changes, because
it is what a student actually reads.

**Everything here is read-only.** There is no tool that submits, posts, edits or
deletes anything in Canvas, and there is no plan to add one. An agent can have
a problem set drafted and waiting; a person still presses submit.

---

## Endpoint

```
POST https://usesyla.app/api/mcp
Authorization: Bearer syla_pat_…
Content-Type: application/json
```

JSON-RPC 2.0 over Streamable HTTP, protocol version `2025-06-18`. One POST per
request, no session to hold open, no SSE required. `OPTIONS` is answered for
browser clients and `GET` returns the same bearer challenge as an unauthorised
`POST`.

The same endpoint serves assistants that connected over OAuth (ChatGPT, Claude)
and agents holding a personal access token. Credentials are told apart by
prefix, never by trying one and falling back, so there is exactly one protocol
implementation and one set of behaviours to reason about.

---

## Authentication

Two credentials reach this endpoint.

**OAuth 2.1 + PKCE** is what an assistant uses. The student pastes the endpoint
into ChatGPT or Claude, the client discovers
`/.well-known/oauth-protected-resource`, registers itself dynamically (RFC 7591)
and runs the authorization code flow. Nothing to configure and nothing to paste
beyond the URL. Grants issued this way carry the legacy scope `read`, which
means everything.

**Personal access tokens** are what your own code uses. A cron job cannot
complete a browser redirect, and asking a student to extract a bearer token out
of ChatGPT's storage is not a design, it is a leak waiting to happen.

Create one at **Settings → Connections → Your own agents**. Tokens:

- are prefixed `syla_pat_`, so secret scanners can recognise one in a repo
- are shown exactly once, and only a SHA-256 hash is stored — a database dump is
  not a set of live credentials to somebody's coursework
- carry an explicit scope set, chosen at creation
- expire after 365 days by default
- are capped at 10 live per account, which bounds what a stolen browser session
  can quietly mint
- stop working the instant they are revoked, the account downgrades from Pro, or
  the account loses access

Agent tokens are a **Pro** feature. Entitlement is re-read on every request
rather than baked into the token, so a cancelled subscription takes effect on
the next call rather than whenever the token happens to expire.

Treat one like an SSH key. It reaches a real person's academic life, and it is
the student's to revoke, not yours.

---

## Scopes

A token grants a subset of four scopes. There is no `write` scope because there
is nothing to write.

| Scope | Grants |
| --- | --- |
| `academic:read` | Courses, assignments, due dates, announcements, workload, study history |
| `materials:read` | Semantic search across lecture slides, readings and course pages |
| `files:read` | The full text of a specific document |
| `changes:read` | What changed, and the polling cursor |

The split that matters is `academic:read` versus `files:read`. A scheduling
agent should be able to see that a reading was assigned and when it is due
without being able to open the reading. That distinction is the entire reason
scopes exist here, and it is why the dashboard defaults new tokens to
`academic:read` and `changes:read` rather than to everything.

Authorisation is **default deny**: a tool with no scope classification is
refused even to a token holding every scope. Adding a tool and forgetting to
classify it breaks that tool loudly instead of exposing it silently.

`tools/list` is filtered by grant, so an agent never sees a tool it cannot call.
Calling one anyway returns an `insufficient_scope` error rather than an empty
result, because an agent that cannot tell "no permission" from "nothing found"
will retry forever.

**Legacy `read`.** Every OAuth grant issued before scopes existed carries the
single scope `read`, and those rows were deliberately not migrated. It is
resolved at read time as all four, which is what means no student has to
reconnect ChatGPT.

---

## Tools

Thirteen. Two exist because ChatGPT requires them by name; the rest are Syla's.

### Academic (`academic:read`)

| Tool | Arguments | Returns |
| --- | --- | --- |
| `list_courses` | — | Connected courses: code, name, professor, term, how much is indexed, last sync |
| `get_course_overview` | `course` *(required)* | One course's identity and state, what is due next, sync freshness |
| `get_upcoming_assignments` | `course`, `days_ahead`, `include_past_due` | Assignments and due dates from structured Canvas records |
| `get_assignment` | `title` *(required)*, `course` | One assignment in full: instructions, rubric, submission type, attached file ids |
| `get_recent_announcements` | `course`, `limit` | What the professor announced, newest first |
| `get_active_work` | — | The class and assignment the student selected in the Syla panel |
| `analyze_workload` | `course` | Deadline collisions across courses, heavy weeks, the next free stretch |
| `recall_study_context` | — | Topics this student keeps returning to, and questions their materials did not answer |

Due dates come from `get_upcoming_assignments` and `get_assignment`, never from
search. Dates live in structured records; a date inferred from a lecture slide
will be wrong.

### Material (`materials:read`)

| Tool | Arguments | Returns |
| --- | --- | --- |
| `search_course_materials` | `query` *(required)*, `course`, `limit` | Ranked passages with citations naming the file and page |
| `search` | `query` *(required)* | ChatGPT's required search tool. Same retrieval, ChatGPT's result shape |

### Files (`files:read`)

| Tool | Arguments | Returns |
| --- | --- | --- |
| `fetch` | `id` *(required)* | The full text of one document, by the id search returned |

### Changes (`changes:read`)

| Tool | Arguments | Returns |
| --- | --- | --- |
| `whats_changed` | `course`, `days_back` | Recent changes ranked by how much they should affect what the student does next |
| `changes_since` | `cursor`, `limit` | Everything since a cursor, for polling |

`whats_changed` is for a person asking "what did I miss". `changes_since` is for
a schedule. Do not poll the first one: it ranks by significance, so it is not a
complete record of what happened.

---

## Polling with `changes_since`

Call it with no cursor and you get the last 24 hours plus a `nextCursor`. Store
that, pass it next time, and you get exactly what is new.

```json
{
  "events": [
    {
      "kind": "assignment",
      "field": "due_at",
      "from": "2026-03-10T23:59:00Z",
      "to": "2026-03-14T23:59:00Z",
      "course": "CHEM 141",
      "significance": "high",
      "at": "2026-03-02T18:04:11Z"
    }
  ],
  "nextCursor": "djE6MjAyNi0wMy0wMlQxODowNDoxMS4wMDBa",
  "hasMore": false
}
```

The cursor advances only by what was actually returned, so a page boundary
cannot skip an event: the next call resumes exactly where this one stopped. When
`hasMore` is true, call again immediately with the new cursor rather than waiting
for your next scheduled run.

The cursor is opaque and versioned. Do not parse it, construct one, or assume it
stays this shape. A value this version does not recognise is refused rather than
misread, and an unparseable cursor falls back to the last 24 hours rather than
erroring, because a poller that crashes on a corrupt cursor stops watching
entirely — the one outcome worse than a repeated event.

**Poll hourly at most.** Canvas data changes on the order of hours, the sync
that feeds this runs on a cadence set by the student's plan, and a tighter loop
spends their rate limit to learn nothing.

---

## First request

Mint a token in the dashboard, then:

```bash
export SYLA_TOKEN="syla_pat_…"

curl -s https://usesyla.app/api/mcp \
  -H "Authorization: Bearer $SYLA_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "get_upcoming_assignments",
      "arguments": { "days_ahead": 7 }
    }
  }'
```

Results come back as MCP content blocks — a `text` block holding JSON:

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "content": [{ "type": "text", "text": "{\"assignments\":[…]}" }]
  }
}
```

To see what a token may actually do, call `tools/list` with it. The response is
already filtered to its scopes.

```bash
curl -s https://usesyla.app/api/mcp \
  -H "Authorization: Bearer $SYLA_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

---

## Limits

**Rate.** 60 requests per minute, per token. Agent tokens are metered per token
rather than per account, so one runaway script cannot exhaust the budget of
another agent belonging to the same student. Over the limit returns a JSON-RPC
error; back off rather than retrying immediately.

**Spend.** Every query costs a query embedding and a rerank pass, metered
against the student's monthly query budget — $1.00 on Pro, roughly 2,000
questions. It is a separate budget from indexing, so an agent that polls hard
cannot stop a student's sync from working, and a heavy sync cannot stop their
assistant from answering.

Reaching it refuses plainly rather than degrading quietly. A student whose
answers silently got worse has no way to know why; `monthly_limit_reached` is
something both they and your code can act on.

**Courses.** Free accounts connect one course. Tools that reach across courses
return a refusal naming the plan rather than silently returning one course's
data as if it were everything.

---

## Errors

Transport failures are HTTP. A `401` carries a `WWW-Authenticate` header naming
the discovery document, and means the credential is expired, revoked, or belongs
to an account that is no longer entitled — in every case, mint a new one rather
than retrying.

Refusals come back as a normal tool result with `isError: true`, carrying both a
sentence and a code. The sentence is for a model, which will read it and tell
the student what happened. The code is in `structuredContent.error`, and it is
what your program should branch on — string-matching English to tell "slow
down" from "you have no permission" is not an interface anybody should have to
build against.

| `structuredContent.error` | Means | Do |
| --- | --- | --- |
| `rate_limited` | Over 60/min for this token | Back off `retryAfterSeconds`, then retry |
| `insufficient_scope` | This token lacks the scope in `needed` | Do not retry. The student must issue a new token |
| `monthly_limit_reached` | The account's query budget is spent | Stop querying until it resets |
| `answering_paused` | Syla paused paid inference globally | Retry later. Nothing is wrong with the account |

Malformed JSON-RPC returns a protocol-level error object instead
(`-32700` parse error, `-32601` unknown method). Server-side detail is logged
against a request id which is returned to you, so a bug report can name one id
instead of pasting a stack trace.

---

## What Syla will not do

- **Submit anything.** No tool posts to Canvas. Ever.
- **Read a course the student did not connect.** Scope is resolved per request
  from their own selections.
- **Index a textbook.** Files over 150 pages are catalogued and never embedded.
  They are as useless to a study agent as they are expensive to store: an agent
  asking about week 6 does not want a 900-page PDF, it wants the lecture.
- **Return a credential after creation.** There is no code path that can.

---

## Testing

```bash
pnpm --filter web eval:agents-offline   # scopes and cursors, no database, runs in CI
pnpm --filter web eval:agents           # tokens against a real database
```

The offline suite covers what a scope string grants and whether a cursor
round-trips exactly. The DB-backed one covers minting, hashing, resolution,
scope enforcement, cross-account revocation, expiry, downgrade and the token
cap. Both assert things that fail silently when wrong, which is why they exist:
a scope that does not restrict, a revocation that does not revoke, an expiry
that does not expire. None of those throw. All of them look fine.

## Where the code is

| Concern | File |
| --- | --- |
| Scope vocabulary, tool classification | `packages/core/src/scopes.ts` |
| Cursor wire format | `packages/core/src/cursor.ts` |
| Token minting, hashing, resolution | `apps/web/src/lib/agent-tokens.ts` |
| Credential routing, transport | `apps/web/src/app/api/mcp/route.ts` |
| Protocol, scope enforcement, metering | `apps/web/src/lib/mcp/rpc.ts` |
| Tool definitions and handlers | `apps/web/src/lib/mcp/tools.ts` |
| ChatGPT's `search` / `fetch` | `apps/web/src/lib/mcp/openai-tools.ts` |
| Dashboard surface | `apps/web/src/components/AgentTokens.tsx` |
