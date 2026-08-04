import "server-only";

/**
 * The JSON Schema the model is constrained to.
 *
 * Deliberately hand-written rather than derived from the zod `LectureNote`.
 * Two reasons: structured outputs reject several things zod emits (defaults,
 * some nullable unions), and the `description` on every field is doing real
 * prompt work here. The schema is the closest instruction to the point of
 * generation, so it is where the per-field rules belong.
 *
 * The model's output is then parsed through the zod schema, which applies
 * defaults and is the type the rest of the app trusts. Strict shape out of the
 * model, normalised shape into the database.
 */

const explained = {
  type: "object",
  additionalProperties: false,
  required: ["plain", "formal", "analogy"],
  properties: {
    plain: {
      type: "string",
      description:
        "The friend-voice explanation. Plain, causal, no jargon that is not defined on the spot. Always present.",
    },
    formal: {
      type: ["string", "null"],
      description:
        "The precise technical statement, for a student who wants exam-ready wording. Null when the plain version is already exact.",
    },
    analogy: {
      type: ["string", "null"],
      description:
        "A concrete parallel, only where one genuinely fits. Null rather than a stretch.",
    },
  },
} as const;

const quizzable = {
  type: ["object", "null"],
  additionalProperties: false,
  required: ["question", "answer"],
  properties: {
    question: { type: "string" },
    answer: { type: "string" },
  },
} as const;

const pages = {
  type: "array",
  items: { type: "integer", minimum: 1 },
  description: "Slide pages this came from. Never a page outside the deck.",
} as const;

export const NOTE_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "title",
    "lectureNumber",
    "oneLine",
    "concepts",
    "formulas",
    "figures",
    "sections",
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

    concepts: {
      type: "array",
      description: "The ideas the lecture introduces, each actually defined.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "explain", "mustKnow", "quiz", "pages"],
        properties: {
          name: { type: "string" },
          explain: explained,
          mustKnow: {
            type: "boolean",
            description: "True only where a student would lose marks without it. Be selective.",
          },
          quiz: quizzable,
          pages,
        },
      },
    },

    formulas: {
      type: "array",
      description: "Every equation worth carrying, with its symbols named.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "latex", "variables", "explain", "whenToUse", "mustKnow", "page"],
        properties: {
          name: { type: "string" },
          latex: {
            type: "string",
            description:
              "Valid LaTeX, no delimiters. Reconstruct the intended maths from the scrambled extraction rather than copying it.",
          },
          variables: {
            type: "array",
            description: "Every symbol in the formula, named. A formula with unexplained symbols is a picture.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["symbol", "meaning"],
              properties: {
                symbol: { type: "string", description: "LaTeX for the symbol alone." },
                meaning: { type: "string" },
              },
            },
          },
          explain: explained,
          whenToUse: { type: ["string", "null"] },
          mustKnow: { type: "boolean" },
          page: { type: ["integer", "null"], minimum: 1 },
        },
      },
    },

    figures: {
      type: "array",
      description:
        "Graphs and diagrams, explained so a student who cannot see the slide still understands what it shows.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["caption", "axes", "whatItShows", "whatChangesIt", "page"],
        properties: {
          caption: { type: "string" },
          axes: { type: ["string", "null"], description: "What the axes are. Null for diagrams with none." },
          whatItShows: { type: "string" },
          whatChangesIt: { type: ["string", "null"], description: "What moves it, and what that movement means." },
          page: { type: "integer", minimum: 1 },
        },
      },
    },

    sections: {
      type: "array",
      description: "Narrative the concepts and formulas do not already carry. Often few or none.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["heading", "explain", "mustKnow", "pages"],
        properties: {
          heading: { type: "string" },
          explain: explained,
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
        prerequisites: {
          type: "array",
          items: { type: "string" },
          description: "What this lecture assumes from earlier ones.",
        },
      },
    },
  },
} as const;
