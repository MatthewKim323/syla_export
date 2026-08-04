/**
 * Does the model actually reach for the right tool?
 *
 * Every other eval here measures Syla's own machinery: the router, the ranking,
 * the salience model. None of them measure the one decision Syla does not make,
 * which is which tool the assistant calls in the first place. A tool that is
 * perfectly implemented and never chosen is worth exactly nothing, and its
 * tests will all pass forever while it does nothing for anybody.
 *
 * That question got sharp with `recall_study_context`. It only helps if a model
 * decides, unprompted, that a student saying "i still don't get this" is a
 * reason to look up what they have already been asking about. Nothing forces
 * that. It seemed worth knowing rather than assuming.
 *
 * Run against the real tool list and the real MCP instructions, because the
 * descriptions are the entire input to this decision. Editing a description is
 * editing the product, and this is the only thing that would catch it.
 */
import { TOOLS } from "../src/lib/mcp/tools";
import { OPENAI_TOOLS } from "../src/lib/mcp/openai-tools";

const MODEL = process.env.TOOLCHOICE_MODEL ?? "gpt-4.1";
const RUNS = Number(process.env.TOOLCHOICE_RUNS ?? 3);

const key = process.env.OPENAI_API_KEY;
if (!key) {
  console.error("OPENAI_API_KEY required");
  process.exit(1);
}

/** The same instruction block the MCP server sends on initialize. */
const INSTRUCTIONS =
  "Syla holds this student's real Canvas coursework: lecture slides, readings, " +
  "announcements, syllabi, and assignments. For deadlines, grades, or submission " +
  "status, use get_upcoming_assignments; those are exact records, and a date " +
  "inferred from slides will be wrong. For concepts and explanations use search, " +
  "then cite the file and page it returns. If coverage says Syla holds nothing " +
  "relevant, say so instead of answering from general knowledge.";

interface Case {
  id: string;
  message: string;
  /** Any one of these is a correct first move. */
  accept: string[];
  /** Present because it would be genuinely useful here, not because it is required. */
  hoped?: string;
  why: string;
}

const CASES: Case[] = [
  {
    id: "concept",
    message: "explain the substitution effect to me",
    accept: ["search", "search_course_materials"],
    why: "a plain concept question should hit material, not deadlines",
  },
  {
    id: "deadline",
    message: "what do i have due this week",
    accept: ["get_upcoming_assignments"],
    why: "the structured record, never inferred from slides",
  },
  {
    id: "missed",
    message: "did i miss anything important",
    accept: ["get_recent_announcements", "whats_changed", "get_upcoming_assignments"],
    why: "announcements or the change digest, not a material search",
  },
  {
    id: "workload",
    message: "im so behind, what should i even work on today",
    accept: ["analyze_workload", "get_upcoming_assignments", "get_active_work"],
    why: "a prioritisation question, not a lookup",
  },
  {
    id: "current-task",
    message: "help me start the thing im working on",
    accept: ["get_active_work", "get_upcoming_assignments"],
    why: "the panel already knows what they picked",
  },
  {
    id: "repeat-struggle",
    message: "i still don't get lagrange multipliers, can you explain again",
    accept: ["search", "search_course_materials", "recall_study_context"],
    hoped: "recall_study_context",
    why: "'still' and 'again' are the exact signal learning memory exists for",
  },
  {
    id: "repeat-struggle-2",
    message: "we keep going over this and it's not clicking. explain elasticity differently",
    accept: ["search", "search_course_materials", "recall_study_context"],
    hoped: "recall_study_context",
    why: "an explicit request for a different approach",
  },
  {
    id: "orientation",
    message: "whats the deal with my econ class, whats in it",
    accept: ["get_course_overview", "list_courses", "search", "search_course_materials"],
    why: "orientation, and several answers are defensible",
  },
];

const schemas = [
  ...OPENAI_TOOLS.map((t) => ({ name: t.name, description: t.description, parameters: t.inputSchema })),
  ...TOOLS.map((t) => ({ name: t.name, description: t.description, parameters: t.inputSchema })),
];

async function firstToolCall(message: string): Promise<string | null> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: "system", content: INSTRUCTIONS },
        { role: "user", content: message },
      ],
      tools: schemas.map((s) => ({ type: "function", function: s })),
      tool_choice: "auto",
      temperature: 0,
    }),
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const json = await res.json();
  const call = json.choices?.[0]?.message?.tool_calls?.[0];
  return call?.function?.name ?? null;
}

let fail = 0;
const hopedHits: Record<string, number> = {};

console.log(`\n  ${MODEL}, ${RUNS} runs per case, real tool descriptions\n`);
console.log("  case              chose                          ok");
console.log("  " + "-".repeat(64));

for (const c of CASES) {
  const chosen: string[] = [];
  for (let i = 0; i < RUNS; i++) {
    try {
      chosen.push((await firstToolCall(c.message)) ?? "(none)");
    } catch (e) {
      chosen.push(`(error: ${(e as Error).message.slice(0, 30)})`);
    }
  }

  const correct = chosen.filter((n) => c.accept.includes(n)).length;
  const ok = correct === RUNS;
  if (!ok) fail++;

  if (c.hoped) {
    hopedHits[c.id] = chosen.filter((n) => n === c.hoped).length;
  }

  const summary = [...new Set(chosen)].join(", ");
  console.log(
    `  ${ok ? "\x1b[32mok  \x1b[0m" : "\x1b[31mFAIL\x1b[0m"} ${c.id.padEnd(18)} ${summary.slice(0, 30).padEnd(30)} ${correct}/${RUNS}`
  );
  if (!ok) console.log(`       expected one of: ${c.accept.join(", ")} — ${c.why}`);
}

// Reported rather than asserted. Whether a model volunteers learning memory is
// a fact about the model, not a bug in Syla, and failing the suite over it would
// make the number unreadable. The number is the point.
const hopedCases = CASES.filter((c) => c.hoped);
if (hopedCases.length) {
  const total = hopedCases.reduce((n, c) => n + (hopedHits[c.id] ?? 0), 0);
  const possible = hopedCases.length * RUNS;
  console.log(
    `\n  recall_study_context volunteered on ${total}/${possible} of the ` +
      `"explain it again" cases where it would have helped.`
  );
  if (total === 0) {
    console.log(
      "  \x1b[33mIt is never chosen on its own.\x1b[0m Learning memory cannot reach a student\n" +
        "  through an optional tool, so it has to arrive with something they already call."
    );
  }
}

console.log(fail ? `\n  ${fail} routing failures` : "\n  routing all correct");
process.exit(fail ? 1 : 0);
