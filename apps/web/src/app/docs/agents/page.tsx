import Link from "next/link";
import { Sparkles } from "lucide-react";
import { SCOPES, SCOPE_LABELS } from "@syla/core";

export const metadata = {
  title: "Build on Syla — Agent API",
  description:
    "Give your own scripts and AI agents read access to your coursework over MCP. Endpoint, tokens, scopes, tools and limits.",
};

/**
 * Developer documentation for the agent surface.
 *
 * Linked from Settings → Connections, which is the only place a token can be
 * minted, so this page's job is the twenty minutes after that click: what the
 * endpoint is, what the token may do, and one request that returns real data.
 *
 * Public and unauthenticated on purpose. Somebody deciding whether Syla is
 * worth paying for should be able to read exactly what they would be building
 * against first, and a docs page behind a login cannot be linked to from
 * anywhere that matters.
 *
 * The scope table is generated from `SCOPES` rather than written out, because
 * a scope that exists in code and not in the docs is how an undocumented
 * permission ships. The reference in `docs/AGENTS.md` mirrors this page.
 */

const ENDPOINT = "https://usesyla.app/api/mcp";

function Section({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mt-10 scroll-mt-8">
      <h2 className="text-[19px] font-medium tracking-[-0.01em] text-ink">{title}</h2>
      <div className="mt-2.5 space-y-3 text-[14.5px] leading-relaxed text-ink-soft">{children}</div>
    </section>
  );
}

function Code({ children }: { children: string }) {
  return (
    <pre className="overflow-x-auto rounded-xl border border-line bg-surface-2 px-4 py-3 text-[12.5px] leading-relaxed text-ink">
      <code>{children}</code>
    </pre>
  );
}

/** Tables scroll rather than squeeze, because these have three columns on a phone. */
function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[30rem] border-collapse text-[13.5px]">
        <thead>
          <tr className="border-b border-line text-left">
            {head.map((h) => (
              <th key={h} className="pb-2 pr-4 font-medium text-ink">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="text-ink-soft">
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-[var(--color-line-soft)] align-top">
              {row.map((cell, j) => (
                <td key={j} className="py-2 pr-4 leading-relaxed">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const T = ({ children }: { children: string }) => (
  <code className="whitespace-nowrap rounded bg-surface-2 px-1.5 py-0.5 text-[12.5px] text-ink">
    {children}
  </code>
);

const ACADEMIC_TOOLS: [string, string][] = [
  ["list_courses", "Connected courses: code, professor, term, how much is indexed, last sync."],
  ["get_course_overview", "One course's state, what is due next, whether the picture is stale."],
  ["get_upcoming_assignments", "Assignments and due dates, from structured Canvas records."],
  ["get_assignment", "One assignment in full: instructions, rubric, and attached file ids."],
  ["get_recent_announcements", "What the professor announced, newest first."],
  ["get_active_work", "The class and assignment the student selected in the Syla panel."],
  ["analyze_workload", "Deadline collisions across courses, heavy weeks, the next free stretch."],
  ["recall_study_context", "Topics they keep returning to, and what their materials never answered."],
];

export default function AgentDocsPage() {
  return (
    <div className="min-h-dvh">
      <main className="mx-auto max-w-2xl px-6 pb-24 pt-12">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-accent text-on-accent">
            <Sparkles size={16} />
          </span>
          <span className="text-[17px] font-semibold tracking-[-0.01em]">Syla</span>
        </Link>

        <div className="label-mono mb-3 mt-8">For developers</div>
        <h1 className="text-[34px] font-medium leading-tight tracking-[-0.02em]">Build on Syla</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-soft">
          Syla is an MCP server over your own coursework. Point any agent that speaks MCP at it and
          it can read your classes, deadlines, assignments and course material, using a token you
          issue and can revoke in one click.
        </p>

        <div className="mt-6 rounded-xl border border-accent bg-accent-soft p-4 text-[14px] leading-relaxed text-ink-soft">
          <strong className="text-ink">Everything here is read-only.</strong> No tool submits,
          posts, edits or deletes anything in Canvas, and none ever will. Your agent can have the
          problem set drafted and waiting. You still press submit.
        </div>

        <Section title="The endpoint" id="endpoint">
          <Code>{`POST ${ENDPOINT}
Authorization: Bearer syla_pat_…
Content-Type: application/json`}</Code>
          <p>
            JSON-RPC 2.0 over Streamable HTTP, protocol version <T>2025-06-18</T>. One POST per
            request. Nothing to keep open, no SSE required.
          </p>
          <p>
            The same endpoint serves ChatGPT and Claude, which connect over OAuth, and your own code,
            which uses a token. There is one protocol implementation, so anything an assistant can
            do here your agent can do too.
          </p>
        </Section>

        <Section title="Get a token" id="tokens">
          <p>
            Create one in{" "}
            <Link href="/connections" className="text-accent-ink hover:text-accent">
              Settings → Connections → Your own agents
            </Link>
            . It is shown exactly once. Syla stores only a hash, so if you lose it you make another.
          </p>
          <p>Tokens expire after a year, and you can hold ten at a time. Every one of them:</p>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              starts with <T>syla_pat_</T>, so secret scanners recognise one committed by accident
            </li>
            <li>carries only the scopes you picked when you made it</li>
            <li>stops working the moment you revoke it, with no cache to wait out</li>
          </ul>
          <p>
            Treat one like an SSH key. It reaches your real coursework, and anything holding it can
            read everything you granted.
          </p>
          <p className="text-ink-faint">Agent tokens are part of Syla Pro.</p>
        </Section>

        <Section title="Scopes" id="scopes">
          <p>
            A token grants some of four things. There is no write scope, because there is nothing to
            write.
          </p>
          <Table
            head={["Scope", "Grants"]}
            rows={SCOPES.map((s) => [<T key={s}>{s}</T>, SCOPE_LABELS[s].detail])}
          />
          <p>
            The useful split is between seeing and opening. A scheduling agent can know a reading was
            assigned and when it is due without being able to read it, which is why new tokens
            default to academic and change access rather than to everything.
          </p>
          <p>
            Tools you did not grant do not appear in <T>tools/list</T>. Calling one anyway returns a
            refusal naming the scope it needed, rather than an empty result that an agent would
            mistake for &ldquo;nothing found&rdquo; and retry forever.
          </p>
        </Section>

        <Section title="Your first request" id="first-request">
          <p>Everything due in the next week:</p>
          <Code>{`curl -s ${ENDPOINT} \\
  -H "Authorization: Bearer $SYLA_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "get_upcoming_assignments",
      "arguments": { "days_ahead": 7 }
    }
  }'`}</Code>
          <p>
            To see exactly what a token can do, call <T>tools/list</T> with it. The response is
            already filtered to its scopes.
          </p>
        </Section>

        <Section title="Tools" id="tools">
          <p>
            Thirteen. Two of them, <T>search</T> and <T>fetch</T>, exist because ChatGPT requires
            those names; the rest are Syla&rsquo;s.
          </p>

          <h3 className="pt-2 text-[15px] font-medium text-ink">Coursework</h3>
          <Table
            head={["Tool", "Returns"]}
            rows={ACADEMIC_TOOLS.map(([name, what]) => [<T key={name}>{name}</T>, what])}
          />
          <p className="text-[13.5px] text-ink-faint">
            Due dates come from these, never from search. A date inferred from a lecture slide will
            be wrong.
          </p>

          <h3 className="pt-2 text-[15px] font-medium text-ink">Material</h3>
          <Table
            head={["Tool", "Returns"]}
            rows={[
              [
                <T key="s">search_course_materials</T>,
                "Ranked passages from slides, readings and pages, each cited by file and page.",
              ],
              [<T key="s2">search</T>, "The same retrieval, in the result shape ChatGPT expects."],
              [<T key="f">fetch</T>, "The full text of one document, by the id a search returned."],
            ]}
          />

          <h3 className="pt-2 text-[15px] font-medium text-ink">Changes</h3>
          <Table
            head={["Tool", "Returns"]}
            rows={[
              [
                <T key="w">whats_changed</T>,
                "Recent changes ranked by how much they should affect what you do next.",
              ],
              [<T key="c">changes_since</T>, "Everything since a cursor. This is the one to poll."],
            ]}
          />
        </Section>

        <Section title="Polling for what is new" id="polling">
          <p>
            Call <T>changes_since</T> with no cursor and you get the last 24 hours plus a{" "}
            <T>nextCursor</T>. Store it, pass it next time, get exactly what is new.
          </p>
          <Code>{`{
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
}`}</Code>
          <p>
            The cursor moves only past what you were actually handed, so a page boundary cannot skip
            an event. When <T>hasMore</T> is true, call again straight away instead of waiting for
            your next run.
          </p>
          <p>
            Treat the cursor as opaque. Do not parse one or build one: the format is versioned and a
            value from a newer version is refused rather than misread.
          </p>
          <p>
            <strong className="text-ink">Poll hourly at most.</strong> Canvas changes on the order of
            hours and the sync feeding this runs on its own cadence, so a tighter loop spends your
            rate limit to learn nothing.
          </p>
        </Section>

        <Section title="Limits" id="limits">
          <p>
            <strong className="text-ink">60 requests a minute, per token.</strong> Metered per token
            rather than per account, so one runaway script cannot starve your other agents.
          </p>
          <p>
            <strong className="text-ink">A monthly query budget.</strong> Every search embeds your
            question and reranks the results, so it is small but not free. It is a separate budget
            from indexing: an agent polling hard can never stop your coursework from syncing.
          </p>
        </Section>

        <Section title="When something is refused" id="errors">
          <p>
            Refusals come back as a normal tool result with <T>isError: true</T>, carrying both a
            sentence and a code. The sentence is for a model to read out. The code, in{" "}
            <T>structuredContent.error</T>, is what your program should branch on.
          </p>
          <Table
            head={["Code", "Means", "Do"]}
            rows={[
              [<T key="a">rate_limited</T>, "Over 60/min on this token.", "Back off, then retry."],
              [
                <T key="b">insufficient_scope</T>,
                "The token lacks the scope named in needed.",
                "Do not retry. Issue a new token.",
              ],
              [
                <T key="c">monthly_limit_reached</T>,
                "The query budget is spent.",
                "Stop querying until it resets.",
              ],
              [
                <T key="d">answering_paused</T>,
                "Syla paused paid inference. Nothing is wrong with your account.",
                "Retry later.",
              ],
            ]}
          />
          <p>
            A <T>401</T> means the credential is expired, revoked, or belongs to an account that
            lost access. In every case make a new token rather than retrying the old one.
          </p>
        </Section>

        <Section title="What Syla will not do" id="never">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              <strong className="text-ink">Submit anything.</strong> No tool writes to Canvas.
            </li>
            <li>
              <strong className="text-ink">Read a course you did not connect.</strong> Scope is
              resolved per request from your own selections.
            </li>
            <li>
              <strong className="text-ink">Index a textbook.</strong> Very long files are catalogued
              and never embedded. An agent asking about week six does not want a 900-page PDF, it
              wants the lecture.
            </li>
            <li>
              <strong className="text-ink">Show you a token twice.</strong> There is no code path
              that can.
            </li>
          </ul>
        </Section>

        <Section title="Questions">
          <p>
            Something missing, or a tool you wish existed?{" "}
            <a href="mailto:founder@usesyla.app" className="text-accent-ink hover:text-accent">
              founder@usesyla.app
            </a>
            .
          </p>
        </Section>

        <div className="rule-fade my-10" />
        <p className="text-[13px] text-ink-faint">
          Syla is not affiliated with, endorsed by, or sponsored by Instructure, Canvas, or OpenAI.
        </p>
      </main>
    </div>
  );
}
