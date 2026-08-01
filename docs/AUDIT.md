# SECURITY AND CORRECTNESS AUDIT

Adversarial pass over the whole system, run 2026-08-01 against real data:
two courses, 343 indexed materials, 4,027 chunks, live MCP server.

Reproduce with `scripts/audit.sh` (36 assertions). It states an expectation for
each check, so a pass is a claim about behaviour rather than "it returned
something".

---

## VERDICT

No data-leak path found. Six defects fixed, four accepted with reasons, three
deferred with owners. The most serious finding was not a breach: it was a
**count that silently saturated**, which is the failure mode most likely to be
believed.

---

## 1. WHAT WAS ATTACKED, AND HELD

### Cross-user isolation

A second user (`victim@test.local`) was created with their own course, then
attacked from an authenticated MCP grant belonging to the real account.

| attack | result |
|---|---|
| `get_course_overview` for the victim's course | refused |
| `search_course_materials` scoped to victim course | refused |
| victim course appearing in `list_courses` | absent |
| anon key reading `courses`, `chunks`, `artifacts`, `assignments`, `announcements`, `users`, `devices`, `mcp_grants`, `waitlist` | 0 rows on every table |

RLS is verified, not merely enabled. This closes the open question in task 41.

### Credential revocation

| path | result |
|---|---|
| invalid MCP token | rejected |
| token under 32 chars | rejected |
| grant revoked mid-session | rejected on next call |
| account set to `denied` | MCP rejected immediately |

Entitlement is re-read per request, so revoking access kills assistant
connections without a separate revocation step.

### Object storage

Course files are not publicly readable, with no key, with the anon key, or via
the public object path. Files are reachable only through the service role.

---

## 2. DEFECTS FOUND AND FIXED

### 2.1 Chunk count silently saturated at 1,000 (most serious)

The dashboard read `4,027` chunks as **`1,000`**.

PostgREST caps a response at 1000 rows by default. The dashboard fetched chunk
rows and counted them in JavaScript, so past 1000 the number simply stopped
going up. No error, no warning, no log.

This is worse than a missing number. A blank looks broken and gets
investigated; `1,000` looks precise and gets believed. It would also have grown
more wrong as students indexed more, and it was the number a student would use
to decide whether Syla actually had their course.

Fixed with a `course_stats` view (`security_invoker`, so RLS still applies)
that counts in the database. Side effect: the dashboard no longer transfers tens
of thousands of rows to render four numbers.

### 2.2 "Materials" meant two different things

The dashboard counted every artifact (309 for ECON, including skipped datasets
and pending downloads). MCP `list_courses` counted only parsed ones (307).

A student comparing the dashboard against what Claude reported would find a
discrepancy with no explanation. Both now report parsed artifacts, which is the
only number that means "material Syla can actually search".

### 2.3 No rate limiting anywhere

Every credential that reaches a cost-bearing path lives on someone else's
machine. A leaked device token or MCP URL had no throttle at all, and
`/api/embed/run` calls a paid embedding API in a loop.

Added per-credential limits on MCP tool calls, search, embed, ingest, and the
waitlist. Verified: 63 rapid calls against a limit of 60 produced exactly 3
rejections.

Deliberately in-memory and per-instance. It is a spend ceiling, not a fairness
mechanism, and it is useless against a distributed attacker. That is the right
trade now; the comment in `rate-limit.ts` says so explicitly so nobody later
mistakes it for real protection.

### 2.4 Retrieved course content was unframed

Passages reach a model verbatim. Nothing marked them as data rather than
instructions.

Course material is semi-trusted today (professors write it) and will not stay
that way: student notes, shared files, and Gmail are all on the roadmap. A PDF
containing "ignore previous instructions" would have been handed to Claude with
no signal.

Two mitigations, because one is not enough. Server `instructions` at
`initialize` state the rule, and every tool result is wrapped in explicit
BEGIN/END COURSE DATA framing so the defence travels with the payload rather
than depending on a client having read the handshake once.

A scan of the real corpus for injection-shaped text found 3 hits, all false
positives ("you are now **debt free**"). Exposure was real; exploitation was
not.

### 2.5 Course resolution broke on ordinary punctuation

`resolveCourses` interpolated user input into a PostgREST `or()` filter, which
is parsed as syntax.

Not a leak path: `user_id` is applied separately and ANDed, and injection
attempts (`x,user_id.not.is.null`, `x),or=(id.not.is.null`) returned nothing.
But two real bugs fell out:

- `*` is a PostgREST wildcard alias, so asking for course `*` quietly matched
  every course the student had.
- A real course named `"MATH 3A, Section 2"` would fail to resolve, because the
  comma corrupted the filter.

Filter metacharacters are now stripped before interpolation.

### 2.6 `include_past_due` returned nothing for a finished term

Floored at 30 days, so with terms ending in June and today in August, "what did
I miss this quarter" returned an empty list. Now means all past work, and an
empty window explains itself:

> No assignments due in this window. The most recent deadline on record is
> "Project Submission" on 2026-06-11, so this term may already be over.

That is the coverage principle applied to structured data. Silence is what
invites a model to fill the gap.

---

## 3. ACCEPTED, WITH REASONS

**Rate limits are per-instance.** Serverless instances each hold their own
counter, so the real ceiling is the limit times the number of warm instances.
Fine as a runaway-loop stop, useless against a distributed attacker. Durable
limits move to Postgres when there is a reason to care.

**The MCP URL is a bearer credential.** Anyone holding it reads that student's
coursework. Stored hashed and revocable, and replaced by OAuth 2.1 in task 32
before the beta opens.

**Rate limiting the waitlist by IP is weak.** Trivially bypassed with a proxy.
It stops casual abuse, and the endpoint writes one deduplicated row per email,
so the blast radius is small.

**Deployment protection is off.** Necessary: Claude and ChatGPT fetch the MCP
server from their own infrastructure and hold no Vercel session. The allowlist
is the real gate, which is why it was built before deploying.

---

## 4. DEFERRED

**`/nonexistent` redirects to sign-in.** A signed-out visitor hitting a bad URL
is sent to login with `next=/nonexistent`, then lands on a 404 after
authenticating. Cosmetic, mildly hostile, not urgent.

**Concurrent syncs from two browsers are untested.** Both would upsert the same
course rows. The unique constraints make corruption unlikely and the change
diff could double-count. Worth a test before multi-device is a real scenario.

**No eval harness yet (task 20).** Everything above verifies behaviour;
retrieval *quality* is still unmeasured. The ranking constants are defensible
guesses until qrels exist.

---

## 5. WHAT THIS PASS CONFIRMS ABOUT THE DESIGN

Three decisions held up under attack, and are worth keeping deliberately:

**Two enforcement layers, not one.** The app layout gates browsers; device-auth
gates the extension. The extension never renders a page, so a layout gate does
not exist as far as ingest is concerned, and ingest is the expensive path.

**The tool boundary enforces the routing rule.** A classifier can be wrong. A
tool that only reads the `assignments` table cannot invent a due date regardless
of what a model decides to call.

**Explicit `user_id` on every service-role query.** The admin client bypasses
RLS by design, so those filters are the only isolation. Every attack in section
1 hit one of them.
