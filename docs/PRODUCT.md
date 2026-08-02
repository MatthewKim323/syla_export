# SYLA — MASTER PRODUCT CONTEXT

Canonical explanation of Syla. `docs/PLAN.md` is how we build it,
`docs/RETRIEVAL.md` is how retrieval works, `docs/NOTES.md` is the lecture-notes
engine, and `docs/DASHBOARD.md` is the control plane's IA. This document is what
it is and why.

Not everything described here belongs in the first version. Section 26 is the
MVP; section 43 is the priority order; section 42 lists what is still unvalidated.
Do not present unresolved questions as finalized decisions.

---

## 1. ONE SENTENCE

Syla connects a student's real academic life to the LLMs they already use, giving
ChatGPT, Claude, and other AI assistants persistent access to their courses,
assignments, lectures, deadlines, announcements, notes, and learning history.

**Connect your classes once. Then talk to ChatGPT or Claude like they already
understand your semester.**

Candidate taglines: Your classes, inside ChatGPT. Give your AI access to school.
Stop re-explaining your classes. Every class gets its own brain. Your semester,
understood. The context layer for school.

---

## 2. THE FUNDAMENTAL PRODUCT DECISION

Syla is not primarily another destination chatbot.

Students already have a routine: open ChatGPT or Claude, ask a school question,
upload documents, explain the class, explain the assignment, explain what the
professor expects, then repeat all of it in the next conversation.

Making students replace that routine with a new Syla chat app creates
unnecessary adoption friction. The better strategy is to improve the routine they
already have.

Syla makes a student's preferred LLM aware of their active courses, course
materials, professor's terminology, assignments, deadlines, announcements,
grades, previous questions, recurring mistakes, and current study priorities.

The student keeps their interface. Syla supplies the missing academic context.

---

## 3. THE PRODUCT STACK

**Layer 1, the student's preferred LLM.** Where most daily interaction happens.
ChatGPT, Claude, other compatible assistants, potentially coding agents and study
tools. The student asks naturally: what do I have due this week, explain today's
ECON 10A lecture, quiz me for my midterm, check whether my draft follows the
rubric, what changed in Canvas, what should I study tonight, find where my
professor explained elasticity, build a plan around all my deadlines.

**Layer 2, Syla's academic intelligence layer.** The main product. Connects to
academic sources, ingests and organizes, maintains Classroom Brains, retrieves
relevant course context, enforces course boundaries, tracks deadlines and
changes, maintains learning memory, provides citations, exposes academic tools to
compatible LLMs. Valuable regardless of which model is currently best.

**Layer 3, the Syla control plane.** A web or mobile app whose purpose is
management, not replacing ChatGPT or Claude. Accounts, connections, uploads,
course selection, source management, sync status, permissions, privacy, Brain
settings, subscription, usage limits, integration setup, learning-memory
controls, error resolution. May include a dashboard and native chat for
convenience; both are secondary to the LLM-native experience.

---

## 4. THE CORE PROBLEM

Academic information is scattered across Canvas, Blackboard, Moodle,
Brightspace, Gmail, Drive, Calendar, lecture slides, PDFs, syllabi, assignment
instructions, announcements, discussion posts, notes, recorded lectures,
textbooks, group chats, grades, personal calendars, and past ChatGPT and Claude
conversations.

Students repeatedly find the same information, upload the same files, and explain
the same context.

A normal LLM does not know which courses the student is taking, what the
professor has covered, which terminology they use, which assignments are due,
whether a deadline changed, what the rubric requires, which topics are on the
next exam, what mistakes the student has made before, which concepts they
understand poorly, what was announced recently, which sources are authoritative,
or how a question relates to the rest of the semester.

Even a long-running chat goes incomplete, stale, hard to retrieve, and
disconnected from live academic systems.

Syla maintains a continuously updated, structured academic context layer that
authorized LLMs can query.

---

## 5. WHAT SYLA IS ACTUALLY SELLING

Not access to a generic model. Students may already pay for one.

Syla sells persistent academic context, automatic course ingestion, reliable
source retrieval, course-specific memory, real-time academic updates, structured
deadline management, personalized learning history, cross-course intelligence,
permissioned access to student data, and compatibility with whichever model the
student prefers.

The model performs reasoning. Syla gives the model the correct information to
reason with. As models improve, Syla becomes more valuable, because better models
reason more effectively over Syla's context.

---

## 6. THE CORE THESIS

The valuable asset is not another chat interface. It is the persistent academic
context layer surrounding the student.

Syla owns the structured understanding of the student, their semester, courses,
materials, deadlines, professor expectations, learning history, strengths and
weaknesses, priorities, and changes across connected systems.

The advantage comes from automatic ingestion, persistent course memory, reliable
course-level scoping, structured academic data, source-grounded retrieval,
continuous synchronization, change detection, cross-course planning, personalized
learning history, and model-independent distribution.

---

## 7. WHO IT IS FOR

College students, especially those balancing school with internships, recruiting,
startups, research, jobs, clubs, hackathons, social life, travel, and personal
projects.

The strongest early archetype is the **overcommitted optimizer**: capable of
succeeding academically but unwilling to let administration, repetitive
searching, and disorganized course systems consume their life. They want to know
exactly what matters, avoid missing assignments, spend less time finding
information, study efficiently, get unstuck quickly, keep strong grades, and
preserve time for everything outside school.

Syla is not an AI cheating product. It is the infrastructure that makes a
student's existing AI significantly more useful for school.

---

## 8. CLASSROOM BRAINS

Every course gets its own persistent Classroom Brain: ECON 10A Brain, PSTAT 120A
Brain, CS 24 Brain, CHEM 1A Brain.

Not a folder of documents. A continuously updated, structured understanding of
the course that an authorized assistant can query.

**Course identity**: name, code, term, professor, TAs, meeting times, links,
grading structure.

**Course materials**: syllabus, lecture slides, PDFs, readings, textbook
excerpts, study guides, notes, practice exams, worksheets, rubrics, assignment
instructions, lecture transcripts.

**Course activity**: assignments, quizzes, exams, projects, announcements,
discussion posts, grade updates, deadline changes, professor emails.

**Semantic understanding**: concepts covered, relationships between them,
professor-specific terminology, formulas, definitions, methods, learning
objectives, common question formats, grading expectations, source citations.

**Student-specific understanding**: questions previously asked, concepts they
struggled with, incorrect answers, recurring mistakes, mastered concepts, study
history, assignment progress, upcoming risk areas.

The Brain evolves through the semester instead of resetting with every new
conversation.

### 8.1 AUTOMATIC LECTURE NOTES

When new lecture slides appear, Syla writes notes for that lecture without being
asked. Not summaries. Structured study notes: every concept defined, every
formula rendered properly with its variables named, every graph and diagram
explained, the professor's own worked examples, the places students get it
wrong, and a study guide. Every section cites the slide it came from.

The bar is that a student who missed the lecture can read the note and sit the
exam. Granola quality, generated from a slide deck.

Notes become part of the Classroom Brain, so an assistant can retrieve them
alongside the source material.

Implementation, cost model, and the risk that indexing generated notes degrades
retrieval: `docs/NOTES.md`.

### 8.2 FUSED LECTURE NOTES

Where a lecture recording exists, Syla combines the recording's transcript with
the slides into one note: what the professor emphasised out loud, examples that
were never on a slide, work done on the board, spoken explanations, and exam
hints where the professor actually said something that supports them. Every
passage carries a timestamp, so "jump to where this was explained" works.

The transcript is not the product. The notes are.

The practical constraint is that lecture video is almost never downloadable.
Panopto, Kaltura, and Echo360 sit behind LTI with downloads disabled by default.
But all three auto-generate captions, and a student viewing a session can reach
them, which is the same posture as reading Canvas through the student's own
session. Captions first, speech recognition only as a fallback.

### 8.3 STUDY MODE

From any lecture note: practice quiz, flashcards, study guide, cheat sheet,
likely exam concepts. Generated from the note rather than the raw slides, which
is cheaper and better because the distillation has already been done and
validated. Every question links back to the slide it tests.

---

## 9. THE IDEAL EXPERIENCE

Create an account. Connect Canvas, Gmail, Drive, or other sources. Syla
identifies the courses and creates a Brain for each. Connect Syla to ChatGPT or
Claude. Open the usual AI interface, select Syla or invoke a course, ask. The LLM
retrieves the relevant context, answers using real course information, and cites
its sources. Syla keeps syncing in the background.

The magic moment: **"I opened the AI I already use, and it already understood my
class."**

---

## 10. THE DAILY WORKFLOW

Syla should feel like an academic source available inside the student's AI.

**Before class**: what did we cover last lecture, what reading was assigned, give
me a five-minute preview.

**During an assignment**: what exactly does this require, which slides are
relevant, compare my outline against the rubric, what am I missing.

**Before an exam**: what topics are actually on the midterm, quiz me using my
professor's terminology, what have I struggled with, build me a two-hour plan.

**Weekly planning**: what is due across all my classes, which deadline changed,
what should I prioritize, where am I at risk.

---

## 11. COURSE SELECTION

Syla must support deterministic course scoping: a specific course, all courses,
the current semester, a specific assignment, a specific exam.

Interaction patterns: "use my ECON 10A Brain", "ask Syla about PSTAT 120A",
picking from a course list, a course-specific entry point, an LLM shortcut, or a
dedicated course conversation preconfigured with the right Brain.

Every request carries stable identifiers: user, semester, course, assignment,
source scope. The system must not rely on the model guessing which course the
student means. When ambiguous, ask or infer carefully from active context.

---

## 12. CROSS-COURSE INTELLIGENCE

Brains stay isolated by default, but Syla supports deliberate semester-level
questions: what deadlines conflict next week, which class needs the most
attention, build a schedule around my three midterms, what can I finish tonight,
which course changed most recently, where am I falling behind, how should I
divide six hours.

Sources must never blend accidentally, only when the student intentionally asks a
cross-course question.

---

## 13. HOW SYLA CONNECTS TO LLMS

Syla stores and organizes academic context, exposes tools through an API,
connector, app, or remote MCP server, the student authorizes the connection, the
LLM invokes Syla when academic context is needed, Syla identifies the
authenticated user, scopes retrieval to the correct course, returns structured
information with source references, and the LLM reasons over it inside the
student's preferred interface.

Potential tools: `list_courses`, `get_course_overview`,
`search_course_materials`, `get_upcoming_assignments`, `get_assignment_details`,
`get_recent_announcements`, `get_exam_scope`, `get_student_weaknesses`,
`get_grade_summary`, `get_semester_priorities`, `create_study_plan`,
`save_learning_event`, `record_student_mistake`.

Tool calls carry `user_id`, `course_id`, `semester_id`, `assignment_id`, `query`,
`source_types`, `date_range`, `retrieval_limit`.

Integration method may differ per platform. The internal academic layer stays
consistent.

---

## 14. PLATFORM REALITY

Syla cannot assume it can silently inject context into every ordinary
conversation. Depending on the platform the student may need to authorize Syla,
select a connector, choose a course entry point, tell the AI to use Syla, use a
dedicated workspace, start from a Syla shortcut, or enable a tool.

The ideal outcome is not invisible invocation everywhere. It is that using Syla
becomes a quick, natural part of the existing routine: open ChatGPT, select
ECON 10A, ask anything.

Design around real platform constraints rather than assuming control over another
company's interface.

---

## 15. THE STANDALONE APPLICATION

Important, but not the primary daily conversational destination. It is the
academic control center.

**Main**: connect accounts, select courses, upload materials, review sources,
resolve sync errors, manage Brains, view deadlines, review changes, control
permissions, configure integrations, manage subscription and usage, review or
delete learning memory, disconnect accounts, delete course data, export data.

**Optional**: semester dashboard, native course chat, assignment workspace, study
tools, notifications, source browser. Useful, especially where external platforms
impose limits, but Syla must not require abandoning the preferred LLM.

---

## 16. THE DASHBOARD'S ROLE

Not a competitor to ChatGPT or Claude as a chat product. It shows what is easier
to understand visually: active courses, upcoming deadlines, recent changes, sync
status, source coverage, overdue work, grade changes, course risk, Brain health,
integration status.

It answers: what is connected, what changed, what is due, is Syla working, what
information does Syla have, which LLMs can access it.

The LLM handles conversation and reasoning. The dashboard handles management,
visibility, and control.

---

## 17. DATA INGESTION

Potential sources: Canvas, Blackboard, Moodle, Brightspace, Gmail, Drive,
Calendar, uploaded PDFs, slides, images, notes, syllabi, textbooks, recorded
lectures, browser pages, manual entries.

The MVP should not attempt all of them. A reasonable start is Canvas, Gmail,
manual uploads, and Drive where practical.

Syla normalizes everything into a consistent internal academic model. The
student's LLM should never need to understand the quirks of an individual LMS.

---

## 18. INTERNAL DATA MODEL

**User**: identity, institution, preferences, connected accounts, subscription,
permissions, LLM integrations.

**Semester**: term, start, end, active courses.

**Course**: id, name, professor, schedule, source integrations, Brain status.

**Artifact**: a source document or piece of content (PDF, lecture, announcement,
email, syllabus, assignment, rubric, note, discussion post).

**Assignment**: title, course, due date, submission type, instructions, rubric,
status, grade, source URL.

**Event**: exam, quiz, lecture, office hours, deadline, milestone.

**Content chunk**: text, embedding, source reference, course, page or timestamp,
date, permissions.

**Concept**: topic, definition, related materials, course, mastery estimate.

**Learning event**: question, incorrect answer, corrected misunderstanding, quiz
result, study session, mastery update.

**Integration session**: platform, authorized user, active course, tool
permissions, recent retrieval activity.

This structure makes Syla academic infrastructure rather than a document-search
tool.

---

## 19. RETRIEVAL REQUIREMENTS

Every chunk preserves user, semester, course, source type, artifact, title,
professor, date, page, timestamp, source URL, permission scope, last sync time,
and source authority.

Retrieval combines structured database queries, semantic search, keyword search,
recency, course scope, source authority, assignment relationships, professor
relationships, and learning history.

**For deadlines, grades, and assignment status, prefer structured records over
semantic guesses.** For conceptual explanations, retrieve lecture materials,
notes, and readings.

Results must distinguish direct course facts, retrieved passages, calculated
information, Syla-generated inferences, general LLM knowledge, and missing or
uncertain information.

See `docs/RETRIEVAL.md` for the implementation.

---

## 20. SOURCES AND CITATIONS

Syla behaves like a trustworthy source provider. Responses identify the original
document, course, page, lecture date, announcement, assignment, passage, and
link.

"According to Lecture 7, slide 18..." or "The deadline was changed in the
professor's July 29 announcement..."

Never return context as an untraceable block of text. The stronger the citations,
the more students trust the connected LLM.

---

## 21. LEARNING MEMORY

Syla should remember how the student learns across conversations: concepts they
repeatedly misunderstand, explanations that helped, professor-specific traps,
common calculation errors, preferred study formats, quiz performance, confidence
by topic, study history, exam preparation progress.

This lives in Syla, not trapped inside one ChatGPT or Claude conversation, so the
student can switch models without losing their academic history. Struggle with a
concept in ChatGPT, and Claude knows to quiz you on it later.

Learning memory must be transparent, editable, permissioned, deletable, and used
carefully.

---

## 22. PROACTIVE INTELLIGENCE

Eventually Syla should not wait for every question: your professor moved Problem
Set 4 to Friday; two midterms and a project fall within three days; a new
announcement changed the submission format; this assignment is worth 20% of your
grade; you struggled with this concept last quiz; tonight is your last
low-pressure study window; the rubric requires a section missing from your draft.

Delivered through the dashboard, email, push, calendar, LLM-generated daily
briefs, or scheduled workflows where supported.

Selective and high signal. Syla must not become another overwhelming academic
notification feed.

---

## 23. ASSIGNMENT WORKSPACES

Instructions, rubric, deadline, submission format, relevant lectures, required
readings, notes, checklist, draft, and source-grounded assistance in one place.
May live inside Syla, inside an LLM conversation, in a browser extension, or
across all three.

The goal is not to generate an answer. It is to eliminate searching across tabs
just to understand what the assignment requires.

---

## 24. CHROME EXTENSION

A lightweight bridge between the browser, academic websites, and Syla: detect the
active Canvas course, save the current page to the right Brain, import assignment
instructions, capture announcements, summarize the current page, explain selected
text with course context, open the right Brain, compare an assignment with its
rubric, detect deadlines, send browser context to ChatGPT or Claude through Syla.

Potential name: **Syla for Canvas**.

Should provide immediate value without depending on risky full browser
automation.

(Implementation note: in the current build the extension is not optional
tooling. It is the primary collector, because it is what makes Canvas ingestion
possible at all. See `docs/PLAN.md`.)

---

## 25. COMPUTER-USE AGENT

Long term, an agent that navigates academic systems and performs limited actions:
find assignments, gather missing materials, add deadlines to a planner, open the
right submission page, prepare a workspace, organize files, draft routine
messages, complete repetitive administration.

Not an MVP dependency. It introduces browser brittleness, authentication
complexity, security risk, accidental submissions, institutional policy concerns,
high inference cost, difficult debugging, and user trust issues.

Prioritize reliable context retrieval and LLM integration. Consequential actions
require explicit student confirmation.

---

## 26. MVP

Prove this: **a student connects a course to Syla, opens the LLM they already
use, and gets a materially better answer because the LLM can access their real
academic context.**

Includes: authentication, Canvas connection, manual uploads, automatic course
creation, assignment and deadline extraction, announcement ingestion,
course-specific Brains, source-grounded retrieval, a working ChatGPT or Claude
integration, reliable course selection, citations, sync controls, permission and
deletion controls, and a lightweight dashboard.

Does not require: a full native chatbot, browser autonomy, every LMS, automatic
submission, social features, a proprietary model, perfect analytics, or every
study tool.

---

## 27. MVP USER FLOW

Create an account. Connect Canvas. Syla imports courses, assignments,
announcements, deadlines, and files, and builds a Brain per course. Connect Syla
to ChatGPT or Claude. Select ECON 10A. Ask a normal academic question. The LLM
calls Syla, Syla retrieves only ECON 10A sources, the LLM answers with citations,
the conversation continues normally, and Syla keeps syncing.

Success is the student thinking: **"My normal AI is suddenly useful for my actual
class."**

---

## 28. INITIAL PRIORITY

Do not try to become a complete academic operating system on every surface. The
first priority is proving the LLM context layer.

1. Connect one academic source reliably.
2. Create accurate Classroom Brains.
3. Expose those Brains to an existing LLM.
4. Make course selection easy.
5. Return accurate, source-grounded information.
6. Keep context synchronized.
7. Demonstrate repeated value across a semester.
8. Add deadline and announcement intelligence.
9. Add learning memory.
10. Add cross-course planning.
11. Expand to more LLMs and sources.
12. Explore autonomous actions later.

---

## 29. DIFFERENTIATION

Syla is not a homework chatbot, PDF summarizer, planner, Canvas wrapper,
calendar, note app, flashcard generator, standalone tutor, or ChatGPT clone.

It differentiates by combining: living inside existing LLM workflows, automatic
multi-source ingestion, persistent course-specific context, structured academic
data, continuous synchronization, source-grounded retrieval, cross-course
planning, personalized learning memory, portability across models, and
student-controlled permissions.

Most educational AI tools ask students to visit another platform. Syla makes the
platforms students already use understand school.

---

## 30. MOAT

**Academic graph**: structured relationships between courses, materials,
assignments, concepts, deadlines, professors, behavior, and outcomes.

**Longitudinal memory**: more useful as it learns courses, habits, weaknesses,
preferences, history, and study patterns.

**Integrations**: reliable ingestion across fragmented education systems is hard
to build and maintain.

**Model portability**: students keep their academic context when they change
models. Moving from ChatGPT to Claude must not cost them their Brain.

**Workflow ownership**: Syla becomes the trusted source layer behind the
student's AI activity.

**Trust**: students must trust Syla with sensitive academic information. Privacy,
reliability, and transparency are durable advantages.

---

## 31. MODEL INDEPENDENCE

No dependence on one provider. ChatGPT can use Syla, Claude can use Syla, future
LLMs can use Syla, students can switch, and Brains, learning memory, and source
access remain intact and controlled by Syla.

The long-term position is an academic data and context operating layer. The
student owns their academic context through Syla; the LLM is the interface used
to reason over it.

---

## 32. MONETIZATION

Freemium subscription, three tiers. The student may already pay for an LLM, so
Syla must justify the additional expense through context and integration value.

**Free.** One active Classroom Brain. Automatic syncing, standard retrieval,
basic assignment help, a small monthly allowance of lecture notes. Enough to
prove the value on one real class.

**Pro, $8/month.** Unlimited Brains, automatic lecture-slide notes, formula
rendering, diagram explanations, study guides and practice quizzes, contextual
retrieval, higher limits. The primary paid tier. The pitch is: your entire
semester, automatically organised inside the AI you already use.

**Plus, $15 to $20/month.** Everything in Pro, plus lecture recording
processing: transcript and slides fused into one note, timestamped explanations,
searchable spoken content, professor emphasis captured, priority processing,
higher usage limits. The pitch is not "video transcription". It is: never take
lecture notes again.

**Usage limits** apply to lecture-note generation, large textbooks, long
recordings, high-volume OCR, frontier-model workflows, and deep analysis. Every
one of those is metered per tier and enforced where the cost is actually
incurred, not where it is declared.

Syla should not promise economically unlimited expensive processing. Note
generation in particular is expensive enough that generating every lecture of
every course eagerly would lose money on every Pro user. See `docs/NOTES.md` §2.

$8 for Pro was modelled against retrieval costs alone, before lecture notes
existed. It needs revisiting once real usage exists.

---

## 33. COST STRATEGY

Use smaller models for extraction and classification, stronger models only when
necessary. Retrieve only relevant context, avoid massive prompts, process
incrementally, cache stable context, compress old history, batch ingestion,
deduplicate files, limit unnecessary OCR, store structured facts separately from
embeddings, and cap expensive operations.

Cost categories: inference, embeddings, vector retrieval, databases, object
storage, OCR, transcription, LMS sync, email sync, background jobs,
notifications, security, observability.

The Classroom Brain is an efficient retrieval system, not one enormous prompt
repeatedly sent to an LLM.

---

## 34. TECHNICAL ARCHITECTURE

**External interaction**: ChatGPT integration, Claude integration, other LLMs,
web app, browser extension.

**Authentication and permissions**: Syla auth, Google OAuth, LMS authorization,
LLM integration authorization, scoped permissions, token encryption, revocation.

**Ingestion**: Canvas, Gmail, Drive connectors, file upload, extension ingestion,
scheduled sync, webhooks where supported.

**Processing**: parsing, OCR, email classification, course classification,
assignment and deadline extraction, deduplication, chunking, embedding, concept
extraction, metadata enrichment, change detection.

**Storage**: relational database, object storage, vector or hybrid index, event
logs, encrypted credentials.

**Intelligence**: course scoping, retrieval, ranking, citations, structured
queries, learning memory, study planning, safety and permission checks.

**Integration**: internal and external APIs, remote MCP server, connector
endpoints, tool definitions, telemetry.

---

## 35. SECURITY AND PRIVACY

Clear consent, minimal permissions, encryption in transit and at rest, secure
token storage, account disconnection, course-level deletion, full account
deletion, data export, audit logs, strict user isolation, no selling student
data, transparent AI usage, protection against cross-user leakage, careful
handling of emails and grades.

External LLMs receive only the specific context required for the active request.
Connecting Syla must not mean sending a student's entire academic history into
every conversation.

Privacy is part of the product experience.

---

## 36. ACADEMIC INTEGRITY

Syla helps students understand their classes, find information, organize work,
learn concepts, prepare for exams, review drafts, track deadlines, and reduce
administrative overhead.

It is not marketed as a cheating service. Risky areas: completing active exams,
circumventing proctoring, submitting work autonomously, impersonating students,
hiding AI use, violating institutional systems, generating prohibited graded
work.

Emphasize assistance, understanding, and organization. Consequential actions stay
under student control.

---

## 37. MARKETING POSITIONING

Weak framing: another AI study assistant, a smarter school chatbot, AI-powered
RAG for education, a vector database for classes, a new student dashboard.

Stronger framing: Give ChatGPT access to your classes. Make Claude understand
your semester. Stop uploading the same lecture slides. Stop explaining your class
from scratch. Every class gets its own AI Brain. Your AI should already know what
is due. Connect Canvas to the AI you already use. Switch models without losing
your semester.

Category: **the academic context layer for AI**.

---

## 38. DISTRIBUTION

TikTok, student creators, campus ambassadors, university-specific launches,
Reddit, Discord, clubs, hackathon networks, referrals, Chrome Web Store, LLM
integration directories, academic productivity communities.

The best demos show the LLM experience directly: ChatGPT already knows the
deadline; Claude finds a detail buried in Lecture 8; the AI notices a changed
rubric; the student switches models without re-uploading; ChatGPT quizzes them on
their real exam scope; the AI remembers last week's struggle; one prompt
summarizes every deadline.

Do not center the demo on a complicated dashboard. The magic is a normal LLM
suddenly understanding a real academic life.

---

## 39. WHAT SYLA IS NOT

Not ChatGPT for students, an AI homework solver, a Canvas chatbot, a Notion
clone, a calendar with AI, a document uploader, a replacement for ChatGPT or
Claude, or another destination study app.

Syla is the persistent academic intelligence and source layer that makes existing
AI assistants aware of a student's real education.

---

## 40. LONG-TERM VISION

Connect an academic life once, access it from any authorized AI. Connect the
institution once, organize every course automatically, use any preferred LLM,
switch models without losing context, ask questions grounded in real sources,
receive proactive warnings, keep learning memory across semesters, know exactly
what matters next, spend less time on administration, and perform well without
letting school consume everything.

Eventually: multiple universities, multiple LMS platforms, graduate students,
high school students, professional certifications, instructor tools,
institutional products, APIs for educational applications, and a broader personal
learning graph.

The first wedge stays: **make the LLM students already use understand their
actual classes.**

---

## 41. CORE PRINCIPLES

**Live where students already work.** Do not force adoption of another daily
chatbot.

**Context over generic generation.** Syla wins by understanding real classes.

**Infrastructure over interface.** The durable product is the context layer, not
a chat screen.

**Automatic over manual.** Students should not repeatedly upload and organize.

**Grounded over confident.** Cite real sources and admit uncertainty.

**Reliable over flashy.** Correct scoping and deadlines matter more than
impressive agent demos.

**Portable over locked-in.** Academic context moves across models.

**Control over opacity.** Students know what is connected and shared.

**Assistance over impersonation.** Syla supports students instead of secretly
acting as them.

**Focused MVP over boiling the ocean.** Prove the LLM-native Brain experience
first.

---

## 42. OPEN QUESTIONS

Still unvalidated. Do not present these as decided.

- Which LLM integration gives the best initial experience?
- How much friction exists invoking Syla inside an LLM?
- Can course selection feel natural?
- Which academic integration creates the strongest first-use value?
- Can Canvas data be imported reliably across institutions?
- Will students trust Syla with their accounts?
- Is course chat, deadline intelligence, or exam preparation the strongest wedge?
- How often should Brains synchronize?
- What academic context should be stored permanently?
- How should learning memory work across models?
- What percentage of students pay on top of an LLM subscription?
- Which features stay free?
- How should expensive processing be limited?
- Which university is the first concentrated launch market?

---

## 43. CURRENT PRIORITY ORDER

Unless explicitly changed, think about Syla in this order:

1. Prove students want their existing LLM connected to their classes.
2. Build reliable academic ingestion.
3. Create accurate Classroom Brains.
4. Integrate those Brains into one major LLM.
5. Make course invocation simple.
6. Provide accurate answers with sources.
7. Keep course information synchronized.
8. Establish repeated weekly usage.
9. Add deadline and announcement intelligence.
10. Add learning memory across conversations.
11. Add support for additional LLMs.
12. Add cross-course planning.
13. Add more proactive assistance.
14. Explore autonomous actions only after trust is established.

---

## 44. ELEVATOR PITCH

Syla connects a student's real academic life to the AI assistants they already
use. Students connect Canvas, Gmail, Drive, and their course materials, and Syla
creates a persistent Classroom Brain for every course. ChatGPT or Claude can then
access their actual lectures, assignments, deadlines, announcements, and learning
history without repeatedly uploading files or explaining context. Syla is not
another chatbot. It is the academic context layer behind the student's preferred
AI.

---

## 45. INVESTOR EXPLANATION

Students increasingly use general-purpose LLMs for school, but those models lack
persistent access to the student's actual academic environment. Every
conversation begins with the same friction: finding documents, uploading files,
explaining the course, reconstructing context.

Syla builds the missing academic context layer. It ingests fragmented information
from learning-management systems, email, documents, lectures, and student
activity, organizes it into persistent Classroom Brains, and exposes those Brains
to authorized AI assistants.

Students keep using whichever model they prefer. Syla provides the structured,
permissioned, continuously updated context required to make those models
genuinely useful for real classes.

As foundation models improve and become interchangeable, durable value shifts
toward context, integrations, workflows, trust, and longitudinal user data. Syla
aims to own that layer for education.

---

## 46. CONSUMER EXPLANATION

You already use ChatGPT or Claude for school. Syla connects those AIs to your
actual classes.

Connect Canvas and your course materials once. Syla builds a Brain for every
class with your lectures, assignments, deadlines, announcements, and course
information.

Then keep using your normal AI. Ask what is due, what changed, what to study,
where the professor explained something, or whether your draft follows the
rubric.

You do not have to upload everything again. Your AI already has the context
through Syla.

---

## 47. THE FUNDAMENTAL BET

**Students will keep using general-purpose LLMs for school, but they will not
want to manually transfer their academic context into those LLMs forever.**

They will want a trusted, persistent layer connecting their classes to whichever
AI they prefer.

That layer is Syla.
