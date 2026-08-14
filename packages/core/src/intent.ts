/**
 * Query intent.
 *
 * The first stage of retrieval is not retrieval. It is a decision about whether
 * to retrieve at all.
 *
 * "When is Problem Set 4 due" has a correct answer sitting in a row of the
 * assignments table. Answering it from a vector search over lecture PDFs
 * produces a confident, plausible, wrong date, and a student who misses a
 * deadline because of Syla never comes back. Some questions must never reach
 * the embedding index.
 *
 * This classifier is a single regex pass, deliberately. It is a hint, not an
 * authority: the MCP tool boundary is the real enforcement, because a tool that
 * only reads `assignments` cannot hallucinate a due date no matter what any
 * classifier decided. Callers always override.
 */

export type Intent =
  /** Deadlines, grades, submission status. Answer from rows, never embeddings. */
  | "structured"
  /** Concepts, explanations, "where did she cover X". Answer from chunks. */
  | "material"
  /** Needs both, structured half first. */
  | "mixed";

export type Axis = "off" | "on" | "strong";

export interface QueryIntent {
  intent: Intent;
  recency: Axis;
  /** Whether to prefer authoritative sources harder than usual. */
  authority: Axis;
  /**
   * Whether the student is preparing for an assessment.
   *
   * This inverts the value of past exams. "Explain price elasticity" wants the
   * lecture that teaches it and is actively hurt by a 2016 midterm; "what will
   * the final ask" wants exactly those midterms. One static authority table
   * cannot express both, so intent selects between them.
   */
  examPrep: boolean;
}

/** Deadlines, grades, status. Facts with exact answers. */
const STRUCTURED = [
  /\b(when|what time|what date)\b.*\b(due|deadline|exam|midterm|final|quiz|submit)/i,
  /\b(due|deadline)s?\b/i,
  /\bwhat('s| is| do i have)?\s*(due|coming up|left|next)\b/i,
  // Recorded values only. Grade *composition* is handled separately below,
  // because "what percent of my grade is the final" and "what did I get on
  // problem set 4" are opposite questions that share the word "grade".
  /\bwhat('s| is| are)?\s+my\s+(current\s+)?(grade|score|mark)s?\b/i,
  /\bwhat did i (get|score|make)\b/i,
  /\b(my )?(score|grade) on\b/i,
  /\bdid i (pass|fail)\b/i,
  /\bam i passing\b/i,
  // The adverb is optional and load-bearing: "which assignments have I
  // *already* submitted" routed to material until the eval's structured slice
  // caught it, and a submission-status answer from lecture prose is the exact
  // failure class this router exists to prevent.
  /\b(did i|have i)\s+(already\s+|not\s+|ever\s+)?(submit|turn(ed)?\s?in|hand(ed)?\s?in)/i,
  /\bhow many points\b/i,
  /\b(overdue|late|missing)\s+(work|assignment)/i,
];

/**
 * Verbs that only ever introduce a request for explanation.
 *
 * Strong enough to stand alone: no deadline or grade question is phrased
 * "explain..." or "why is...". A question can therefore be both structured and
 * material at once, which is what "mixed" is for.
 */
const MATERIAL_VERB =
  /\b(explain|define|meaning of|how does|why does|why is|summari[sz]e|walk me through|help me understand)\b/i;

/**
 * An opener that merely looks definitional.
 *
 * Weak on purpose. "What is due this week" opens exactly like "what is price
 * elasticity", and treating the opener as proof of a definition routed it to
 * mixed, which searched the slides and returned ten lecture passages that
 * happened to contain the word "due".
 */
const WEAK_OPENER = /\b(what is|what are)\b/i;

/**
 * Explanation and location. Answers live in the material.
 *
 * These are unambiguous: no deadline or grade question phrases itself as
 * "walk me through" or "which lecture covers".
 */
const MATERIAL = [
  /\b(where|which lecture|which slide|which reading)\b.*\b(cover|explain|discuss|mention|say)/i,
  /\b(summarize|summarise|walk me through|help me understand)\b/i,
  /\b(quiz me|test me|practice)\b/i,
  /\b(example|derivation|proof|formula|equation)\b/i,
];

/** Preparing for an assessment, where past papers become the best source. */
const EXAM_PREP = [
  /\b(study|studying|revise|revising|prep|preparing|practice|practise)\b/i,
  /\bwhat('s| is| will be| should i expect)?\b.*\b(on|for)\b.*\b(exam|midterm|final|quiz|test)\b/i,
  /\b(exam|midterm|final|quiz|test)\b.*\b(cover|include|ask|topics|scope|format)\b/i,
  /\bpast (exam|paper|midterm|final)s?\b/i,
  /\bquiz me\b/i,
];

/** "What changed", "recently", "this week": time-bounded questions. */
const RECENCY_ON = [
  /\b(recent|recently|latest|new|update[ds]?|change[ds]?|announce)/i,
  /\b(this|next|last)\s+(week|class|lecture|monday|tuesday|wednesday|thursday|friday)\b/i,
  /\b(today|tomorrow|tonight|right now)\b/i,
];

const RECENCY_STRONG = [/\b(today|tonight|right now|just now|this morning)\b/i];

/** Definitional questions should not be skewed by how recent a slide is. */
const CANONICAL = [/\b(what is|what are|define|definition of|meaning of)\b/i];

const any = (patterns: RegExp[], text: string) => patterns.some((p) => p.test(text));

export function classifyQuery(query: string): QueryIntent {
  const examPrep = any(EXAM_PREP, query);
  let structured = any(STRUCTURED, query);
  const materialUnambiguous = any(MATERIAL, query);

  // Grade composition is a policy question, answered by the syllabus or the
  // course-information slides, not by any structured record. Measured: routing
  // these as structured returned nothing at all, because no structured tool
  // holds a grading scheme.
  //
  // The distinction is what is being asked for, not whether the word "grade"
  // appears. "What did I get on problem set 4" wants a recorded value; "what
  // percent of my grade is the final" wants the scheme itself.
  const COMPOSITION = [
    /\bhow\b.*\b(grade|grading|score)s?\b.*\b(calculat|comput|work|determin|weigh)/i,
    /\bwhat\s+(percent|percentage|fraction|proportion|share)\b/i,
    /\bhow much\b.*\b(worth|count|weigh)/i,
    /\b(grading|grade)\s+(policy|scheme|breakdown|structure|weight)/i,
    /\b(weighted|weighting)\b/i,
    /\bworth\b.*\b(percent|%|of (my|the) grade)/i,
  ];
  const composition = any(COMPOSITION, query);
  if (composition) structured = false;

  // A bare "what is" only counts as a material signal when nothing structured
  // is being asked for. "What is due this week" is a deadline question wearing
  // a definition's clothes. An explicit material verb always counts, so "what
  // is due this week and explain what it covers" stays mixed rather than
  // losing its second half.
  //
  // Ordering matters: this runs after COMPOSITION has already cleared the
  // structured flag, so "how is my grade calculated" still reaches the
  // material index where the grading slide lives.
  const material =
    materialUnambiguous || MATERIAL_VERB.test(query) || (WEAK_OPENER.test(query) && !structured);

  const intent: Intent =
    structured && material ? "mixed" : structured ? "structured" : "material";

  // Canonical wins over recency, unless an explicit time bound also appears.
  // "What is elasticity" is timeless; "what is elasticity, and what did we
  // cover today" is not.
  const explicitlyTemporal = any(RECENCY_ON, query);
  const canonical = any(CANONICAL, query) && !explicitlyTemporal;

  const recency: Axis = canonical
    ? "off"
    : any(RECENCY_STRONG, query)
      ? "strong"
      : explicitlyTemporal
        ? "on"
        : "on";

  // Grading and requirement questions should lean harder on the syllabus and
  // rubric than an ordinary conceptual question would.
  //
  // Composition counts on its own. The word list has "grading" and "graded"
  // but not bare "grade", so "what is the grading breakdown" leaned on the
  // syllabus while "how is my grade calculated" did not, despite being the
  // same question. A composition question is a grading-policy question by
  // definition, which is a sounder rule than adding another word.
  const authority: Axis =
    composition ||
    /\b(rubric|grading|graded|worth|weight|requirement|policy|syllabus)\b/i.test(query)
      ? "strong"
      : "on";

  return { intent, recency, authority, examPrep };
}

/**
 * Material intent still reaches the index; structured intent must not. Kept as
 * its own function so the check reads the same everywhere it appears.
 */
export function shouldSearchMaterial(intent: Intent): boolean {
  return intent !== "structured";
}
