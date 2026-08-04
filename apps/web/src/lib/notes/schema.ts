import "server-only";

/**
 * The JSON Schema the model is constrained to.
 *
 * Deliberately hand-written rather than derived from the zod `LectureNote`,
 * and deliberately smaller than it.
 *
 * Structured outputs compile a schema into a grammar, and that grammar has a
 * size limit the first version of this file blew through. It is also not free
 * in a second sense: every slot the schema offers is a slot the model feels
 * obliged to fill, and output tokens are roughly 79% of the bill on the
 * text-first path. So this asks for the parts of a note that only the
 * generation pass can produce, and nothing else.
 *
 * Everything omitted here has a default in the zod schema:
 *
 *   sections     concepts and formulas already carry the narrative
 *   quiz         Study Mode generates these from the finished note, which is
 *                ~3k tokens instead of the whole deck and therefore far cheaper
 *   analogy      folded into `plain`, where a good one belongs anyway
 *   axes,        folded into `whatItShows`; splitting a figure into three
 *   whenToUse    fields produced three thin sentences instead of one good one
 *
 * Numerical constraints are absent because structured outputs reject them.
 * `invalidCitations` is the real page guard and it runs on the parsed result.
 */

const explained = {
  type: "object",
  additionalProperties: false,
  required: ["plain", "points", "formal"],
  properties: {
    plain: {
      type: "string",
      description:
        "ONE sentence. The takeaway on its own, plain and causal. Not a paragraph: the detail belongs in points.",
    },
    points: {
      type: "array",
      items: { type: "string" },
      description:
        "Two to four short supporting lines, one idea each. Wrap the key term in **double asterisks**. Fragments are fine. Never a paragraph.",
    },
    formal: {
      type: ["string", "null"],
      description:
        "The precise technical statement, for a student who wants exam-ready wording. Null when the plain version is already exact.",
    },
  },
} as const;

const pages = {
  type: "array",
  items: { type: "integer" },
  description: "Slide pages this came from. Never a page outside the deck.",
} as const;

export const NOTE_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "title",
    "lectureNumber",
    "oneLine",
    "arc",
    "formulas",
    "examples",
    "traps",
    "studyGuide",
  ],
  properties: {
    title: { type: "string", description: "The lecture's subject. Not the filename." },
    lectureNumber: { type: ["integer", "null"] },
    oneLine: {
      type: "string",
      description:
        "One sentence on what this lecture is arguing. Not a topic list. Something a student could repeat back.",
    },

    arc: {
      type: "array",
      description:
        "The path through the lecture, IN ORDER. Six to nine steps. Each one builds on the last. This is the main read and where most of your effort goes.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["heading", "why", "lead", "points", "formula", "mustKnow", "pages"],
        properties: {
          heading: {
            type: "string",
            description:
              "A short topic phrase: TWO TO FIVE WORDS, no verb, never a sentence. 'The income effect'. 'Choosing lambda'. 'Why Giffen goods exist'. The claim belongs in lead; do not say the same thing twice.",
          },
          why: {
            type: ["string", "null"],
            description:
              "One sentence on why this step comes here, in terms of what the previous step established. This is the connective tissue and the slides never state it. Null ONLY for the first step.",
          },
          lead: { type: "string", description: "ONE sentence. The takeaway of this step." },
          points: {
            type: "array",
            items: { type: "string" },
            description:
              "Three to five short lines, one idea each. Wrap the key term in **double asterisks**. Fragments are fine. Never a paragraph.",
          },
          formula: {
            type: ["object", "null"],
            additionalProperties: false,
            required: ["latex", "variables"],
            description: "The equation this step turns on, if it turns on one. Null otherwise.",
            properties: {
              latex: { type: "string", description: "Valid LaTeX, no delimiters." },
              variables: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["symbol", "meaning"],
                  properties: {
                    symbol: { type: "string" },
                    meaning: { type: "string" },
                  },
                },
              },
            },
          },
          mustKnow: { type: "boolean" },
          pages,
        },
      },
    },

    examples: {
      type: "array",
      description: "The professor's own worked examples, with real numbers where the slides give them.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["setup", "steps", "answer", "point", "pages"],
        properties: {
          setup: { type: "string" },
          steps: { type: "array", items: { type: "string" } },
          answer: { type: "string" },
          point: {
            type: ["string", "null"],
            description:
              "Why the professor chose this example, when that is itself the lesson. Often the part students skim and the exam tests.",
          },
          pages,
        },
      },
    },

    traps: {
      type: "array",
      description:
        "Where students actually lose marks: colliding notation, counterintuitive results, a library argument that means something different from the lecture's symbol. The highest-value part of the note.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["trap", "why", "correction", "pages"],
        properties: {
          trap: { type: "string" },
          why: { type: "string" },
          correction: { type: "string" },
          pages,
        },
      },
    },

    studyGuide: {
      type: "object",
      additionalProperties: false,
      required: ["mustKnow", "likelyTested", "prerequisites"],
      properties: {
        mustKnow: { type: "array", items: { type: "string" } },
        likelyTested: { type: "array", items: { type: "string" } },
        prerequisites: { type: "array", items: { type: "string" } },
      },
    },
  },
} as const;
