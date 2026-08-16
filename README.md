<p align="center">
  <img src="apps/extension/icons/icon128.png" width="96" alt="Syla" />
</p>

<h1 align="center">Syla</h1>

<p align="center"><strong>The academic context layer for AI.</strong><br/>
Connect your classes once, then talk to ChatGPT like it already understands your semester.</p>

<p align="center">
  <a href="https://usesyla.app">usesyla.app</a> ·
  <a href="docs/PRODUCT.md">Product thesis</a> ·
  <a href="docs/RETRIEVAL.md">Retrieval design</a> ·
  <a href="docs/RETRIEVAL_AUDIT.md">Lab report</a> ·
  <a href="docs/AUDIT.md">Security audit</a>
</p>

---

## About this repository

Syla has been built in private since day one, and it stays that way: the
private monorepo remains the live home of development. What you are looking
at is a public export of that repo, with its full commit history intact,
published specifically for the GitHub x MLH microgrant review. Credentials,
operational configuration, and local working files never left the private
side; everything else is here, unedited. Nothing in this tree is a demo
scaffold or a hackathon shell: this is the production codebase behind
[usesyla.app](https://usesyla.app), a window into a working company's repo
rather than a repo dressed up to look like one.

The work is months deep. Before this monorepo existed I spent months building
personal context infrastructure in private: a retrieval brain over thousands
of pages of my own data, with hybrid search, intent routing, and memory, the
frontier-AI problems of context management solved on a real corpus long before
they had a product attached. Syla's retrieval stack is directly adapted from
that system ([docs/RETRIEVAL.md](docs/RETRIEVAL.md) records what was copied,
what was changed for the academic domain, and what was added).

The thesis was already winning in public before Syla had a name. My previous
project, [bro](https://devpost.com/software/bro-fq68bo), an always-on personal
AI agent with a memory you can literally watch build itself, took three awards
at UCR's hackathon. bro proved to me that the durable product is not the agent
or the chat box, it is the persistent context layer underneath it. Syla is the
pivot that followed: the same context-layer thesis, pointed at the domain
where the pain is sharpest and least solved, school. This repo is where that
conviction became a product:

**224 commits in 16 days. ~50,000 lines of TypeScript and SQL. 44 database
migrations. 23 design documents. One person.**

The commit log is the honest record of how it was built. Read it newest-first;
every message says what changed and why it mattered.

---

## The problem

Students already use ChatGPT and Claude for school. But every conversation
starts from zero: find the PDF, upload the slides, explain the class, explain
the assignment, explain what the professor expects, then do all of it again
tomorrow in a new chat.

The model is not the missing piece. The **context** is. A frontier LLM does not
know which courses you take, what Lecture 8 covered, which terminology your
professor uses, what changed in Canvas last night, or that Problem Set 4 moved
to Friday.

Academic information lives scattered across Canvas, slides, PDFs, syllabi,
announcements, and past conversations. Students are the human middleware
shuttling it into their AI, one upload at a time.

## What Syla is

Syla is a persistent academic context layer that sits between a student's real
classes and the LLM they already use.

Connect Canvas once. Syla ingests courses, lectures, files, assignments,
announcements, and deadlines, and builds a **Classroom Brain** per course: a
continuously synced, structured, searchable understanding of that class. Then
ChatGPT (via a remote MCP connector) can query it directly:

> "what's due this week" · "where did she explain elasticity" · "quiz me on
> the actual midterm scope" · "what changed in Canvas since yesterday"

Answers come back scoped to the right course, grounded in real materials, with
citations that resolve to the actual slide and page. The student never leaves
the AI they already use. That is the entire product decision: **improve the
routine students already have instead of asking them to adopt another chatbot.**

## Why this is new

Three things converged in the last year that make this product possible now,
and Syla is built directly on all three:

1. **Remote MCP became real.** OAuth-protected MCP servers can now plug
   directly into ChatGPT and Claude. Syla ships one server that serves any
   compliant assistant, which makes it model-independent by construction. The
   student can switch models without losing their semester. That portability
   *is* the thesis: as models commoditize, durable value moves to the context
   layer.

2. **Canvas ingestion without institutional permission.** Institutional LMS
   API keys are effectively unobtainable for a consumer product. Syla's Chrome
   extension rides the student's own logged-in session and calls the same
   `/api/v1/*` JSON endpoints the Canvas frontend itself uses. No password ever
   touches Syla, SSO/Duo/MFA are already satisfied, and it works at every
   Canvas school in the world rather than only the ones that approved us.

3. **Retrieval is finally cheap enough to be honest.** Hybrid keyword + vector
   search, cross-encoder reranking, and selective query expansion over a
   per-course corpus now cost cents, which makes source-grounded, citation-first
   answers economically viable at an $8/month price point.

Most educational AI asks students to visit another platform. Syla makes the
platforms students already use understand school. Nobody owns that layer yet.

## Architecture

Five planes, deliberately separable ([docs/PLAN.md](docs/PLAN.md)):

```
COLLECTION    Chrome extension (MV3), runs in the student's own Canvas session
              calls Canvas /api/v1, downloads files, ships normalized payloads
                                        │
INGESTION     Next.js API on Vercel Fluid Compute
              parse → chunk → embed → contextualize → index (pgvector, HNSW)
                                        │
BRAIN         Supabase Postgres: courses, artifacts, assignments, events,
              chunks, change log. Structured facts live apart from embeddings.
                                        │
RETRIEVAL     13-stage pipeline behind typed MCP tools
              router → keyword ∥ vector → RRF → rerank → dedup → citations
                                        │
SURFACE       Remote MCP server (OAuth) for ChatGPT · web control plane
              for connections, sync status, permissions, billing
```

The one retrieval rule that matters most
([docs/RETRIEVAL.md](docs/RETRIEVAL.md)): **deadline, grade, and status
questions are never answered by semantic search.** "When is Problem Set 4 due"
has a correct answer sitting in a database row; answering it from vector search
over PDFs produces a confident, plausible, wrong date, and a student who misses
a deadline because of Syla never comes back. So intent routing happens at the
tool boundary itself: structured questions hit SQL, conceptual questions hit
hybrid search, and the model cannot point the wrong tool at the wrong question.

## Measured like a lab, not vibes-checked

The unusual thing about this codebase is not the feature list. It is that every
subsystem has an adversarial measurement attached to it, committed to the repo:

- **Retrieval eval harness** ([apps/web/evals/](apps/web/evals/)): 35
  hand-labeled questions over a real course corpus, scored with nDCG, recall,
  MRR, and P@k. `pnpm eval` exits non-zero against the committed baseline, so
  retrieval regressions fail CI before they ship. Includes an ablation runner
  that measures what each pipeline stage is actually worth, and a written
  post-mortem of how the first gold labels were wrong and why
  ([evals/README.md](apps/web/evals/README.md)).
- **Retrieval audit** ([docs/RETRIEVAL_AUDIT.md](docs/RETRIEVAL_AUDIT.md)):
  the pipeline measured against 2026 frontier retrieval practice on a live
  corpus of 3 real courses, ~4,700 chunks, 311 artifacts. Every number produced
  by the committed harness, nothing estimated.
- **Security audit** ([docs/AUDIT.md](docs/AUDIT.md)): an adversarial pass
  with a real attacker account trying to reach a victim account's courses
  through the live MCP server. 36 scripted assertions, reproducible with
  `scripts/audit.sh`. Verdict, defects, and accepted risks written down.
- **Load and chaos lab** ([docs/LOADTEST.md](docs/LOADTEST.md)): waitlist
  bursts from 100 distinct IPs, MCP tool storms against rate limits, SSR
  concurrency, all with pass/fail gates on errors and counter correctness.
- **Release preflight** ([apps/web/preflight/](apps/web/preflight/)): 52
  automated checks against the production origin before any release, plus a
  scheduled GitHub Actions smoke test against production
  ([.github/workflows/](.github/workflows/)).
- **Unit economics** ([docs/NOTES.md](docs/NOTES.md), `packages/core`):
  every paid model call is metered where the cost is incurred. Per-tier spend
  caps, a global daily cap across all accounts, and a break-glass kill switch
  that degrades retrieval to keyword search instead of breaking the product.

This is what "true AI product" means here: not a prompt wrapped in a UI, but
retrieval infrastructure with evals, baselines, ablations, abuse testing, and
cost controls, built the way a serious lab builds it.

## Current state

Syla v1 is deliberately narrow ([docs/LAUNCH_V1.md](docs/LAUNCH_V1.md)):
Canvas is the academic source, ChatGPT is the assistant surface, Stripe owns
subscriptions. It is deployed at [usesyla.app](https://usesyla.app) with the
automated release checklist green; the remaining launch gates are the human
ones, Chrome Web Store and ChatGPT connector marketplace review.

Behind the v1 surface, the next layers are already designed and partially
built in this tree: automatic lecture notes with per-slide citations
([docs/NOTES.md](docs/NOTES.md)), fused slide + lecture-caption notes with
timestamps, study mode (quizzes and guides generated from validated notes),
and cross-course planning.

## What the microgrant accelerates

- **Marketplace launch**: Chrome Web Store and ChatGPT connector listing
  review, the last two gates between this codebase and public students.
- **A concentrated campus pilot**: one university, real semesters, real
  corpora, which is what the eval harness was built to measure against.
- **The lecture notes engine**: the highest-value paid feature, fully designed
  in `docs/NOTES.md` with its cost model, waiting on inference budget.
- **A second LMS and a second assistant**: Blackboard/Moodle ingestion and a
  Claude connector, which turns "model-independent by construction" from an
  architecture claim into a demo.

## Repository map

```
apps/extension/      Chrome MV3 collector: Canvas probe, sync fleet, PDF text
apps/web/            Next.js app: MCP server, OAuth, ingestion API, retrieval,
                     control plane, billing, admin ops
apps/web/evals/      retrieval lab: qrels, metrics, baseline gate, ablation
apps/web/preflight/  52 release checks run against production
apps/web/loadtest/   concurrent-traffic and abuse scenarios
packages/core/       shared domain: plans, spend caps, canvas types, palette
supabase/migrations/ 44 migrations: schema, HNSW, rate limits, funnels
docs/                23 design documents; start with PRODUCT.md and PLAN.md
```

To run it you need a Supabase project and the environment described in
[.env.example](.env.example); see [HANDOFF.md](HANDOFF.md) for the release
workflow.

## Built by

Matt Kim ([@MatthewKim323](https://github.com/MatthewKim323)), solo,
founders@kalilabs.ai. Months of context-management infrastructure built in
private, then designed, measured, and shipped as Syla alone, because I believe
the context layer for education is going to be big infrastructure and I wanted
the foundation to be right before it was public. This export is the receipts.

Built AI-native end to end: agentic tooling drives the review, eval, and
release loops, and GitHub Copilot sits in the editor workflow. That is not
incidental to the product, it is the same bet Syla makes: AI is most valuable
when it has real context about your actual work. Copilot has that for code.
Syla builds it for a student's semester.
