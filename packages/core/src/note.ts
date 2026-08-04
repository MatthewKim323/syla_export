import { z } from "zod";

/**
 * The shape of a lecture note.
 *
 * Two rules govern this schema, and both exist for reasons that cost money or
 * trust when broken.
 *
 * **Every piece carries the slide it came from.** `pages` is required almost
 * everywhere, because a note without provenance is a hallucination surface and
 * a note with it is a study aid. It is also the same discipline retrieval
 * already follows: a passage that cannot say where it came from is a passage we
 * cannot cite.
 *
 * **Every piece carries all of its layers.** Students disagree about how notes
 * should read, so the note holds the plain explanation, the precise statement,
 * and a question/answer form at once, and the reader shows the ones that
 * student asked for. Generating per preference would mean a fresh bill and a
 * thirty-second wait every time somebody changed a setting, and on the
 * text-first path output tokens are about 79% of the cost. Rendering per
 * preference is instant and free.
 *
 * See docs/NOTES.md.
 */

/** Slide pages backing a claim. Empty is allowed only where marked. */
const Pages = z.array(z.number().int().positive());

/**
 * The two ways of saying the same thing.
 *
 * `plain` is mandatory and `formal` is not, which is the right way round. A
 * note that only has the rigorous version is the one students told us reads
 * like a textbook; a note that only has the plain version cannot be used to
 * answer an exam question. Writing both once is cheaper than writing either
 * one twice.
 */
export const Explained = z.object({
  /**
   * One sentence. The takeaway, on its own.
   *
   * This was a paragraph and it produced walls: four dense sentences per idea,
   * every idea looking identical, nothing scannable. Notes are read at speed
   * the night before an exam, and a paragraph makes a reader start at the top
   * and hunt. One line then bullets makes the same content answerable at a
   * glance, which is the entire difference between a note and prose.
   */
  plain: z.string(),
  /**
   * Two to four short supporting lines.
   *
   * Where the detail lives. May carry `**bold**` on the term being defined,
   * which is the only markup the renderer understands: enough to make a key
   * phrase land, not enough to become a markdown pipeline.
   */
  points: z.array(z.string()).default([]),
  /** The precise statement, for the reader who turned that layer on. */
  formal: z.string().nullable().default(null),
  /**
   * A concrete comparison. The one field that genuinely cannot be layered at
   * render time, because the model has to invent it, so it is generated up
   * front and hidden when unwanted.
   */
  analogy: z.string().nullable().default(null),
});

/**
 * Quizzable form.
 *
 * Generated with the note rather than later, which makes Study Mode close to
 * free: the quiz is already written by the time a student asks for one.
 */
export const Quizzable = z.object({
  question: z.string(),
  answer: z.string(),
});

/**
 * One stop on the path through the lecture.
 *
 * This is the change that made notes worth reading. Before it, a note was a
 * flat array of concepts in slide order: twelve things, all the same weight,
 * no indication which one you need first or why any of them exist. That is an
 * extraction, not an understanding, and it reads like one.
 *
 * A lecture is an argument. It opens with a problem, builds the machinery to
 * measure it, then solves it, and every step only makes sense because of the
 * one before. `arc` is that sequence, in order, and `why` is the connective
 * tissue: the sentence that says what this step needs from the last one.
 *
 * Ordering is the content here. Reordering these steps would break the note in
 * a way that reordering a list of definitions never could.
 */
export const Step = z.object({
  /** What this step establishes. Not a topic label: a claim. */
  heading: z.string(),
  /**
   * Why this comes here, in terms of what came before.
   *
   * The one field that cannot be recovered from the slides, because a deck
   * shows the order without ever explaining it. Null only for the first step,
   * which has nothing behind it.
   */
  why: z.string().nullable().default(null),
  /** One sentence. The takeaway. */
  lead: z.string(),
  /** Short supporting lines, `**bold**` on the term being defined. */
  points: z.array(z.string()).default([]),
  /** At most one equation per step, where the step turns on one. */
  formula: z
    .object({
      latex: z.string(),
      variables: z.array(z.object({ symbol: z.string(), meaning: z.string() })).default([]),
    })
    .nullable()
    .default(null),
  mustKnow: z.boolean().default(false),
  pages: Pages.default([]),
});

export const Concept = z.object({
  name: z.string(),
  explain: Explained,
  /** Drives the cram render, which filters rather than regenerating. */
  mustKnow: z.boolean().default(false),
  quiz: Quizzable.nullable().default(null),
  pages: Pages,
});

export const Formula = z.object({
  name: z.string(),
  /** LaTeX. Rendered by KaTeX server-side, so it never ships a math bundle. */
  latex: z.string(),
  /**
   * Every symbol named. A formula whose variables are unexplained is a picture,
   * and the professor's slides already have the picture.
   */
  variables: z.array(z.object({ symbol: z.string(), meaning: z.string() })),
  explain: Explained,
  whenToUse: z.string().nullable().default(null),
  mustKnow: z.boolean().default(false),
  page: z.number().int().positive().nullable().default(null),
});

/**
 * A graph or diagram, explained.
 *
 * The pages this covers are the ones the text layer cannot represent, and they
 * are the only pages worth paying a vision pass for. Measured on the real
 * corpus: 3.2% of slide pages yield no extractable text at all.
 */
export const Figure = z.object({
  caption: z.string(),
  /** What the axes are. Null for diagrams that have none. */
  axes: z.string().nullable().default(null),
  whatItShows: z.string(),
  /** What moves it, and what that movement means. */
  whatChangesIt: z.string().nullable().default(null),
  page: z.number().int().positive(),
});

export const Section = z.object({
  heading: z.string(),
  explain: Explained,
  mustKnow: z.boolean().default(false),
  pages: Pages,
});

export const WorkedExample = z.object({
  setup: z.string(),
  steps: z.array(z.string()),
  answer: z.string(),
  /** Why the professor chose this example, when that is itself the lesson. */
  point: z.string().nullable().default(null),
  pages: Pages,
});

/**
 * Where students actually lose marks.
 *
 * Distinct from concepts because it is the highest-value content in the note
 * and the part least likely to be recoverable from the slides: a deck rarely
 * says "this notation collides with the library's".
 */
export const Trap = z.object({
  trap: z.string(),
  why: z.string(),
  correction: z.string(),
  pages: Pages.default([]),
});

/**
 * Spoken material, on the fused pipeline only.
 *
 * Null on a slides-only note rather than an empty array, so the reader can tell
 * "there was no recording" apart from "there was a recording and the professor
 * said nothing that was not on a slide".
 */
export const Spoken = z.object({
  text: z.string(),
  /** Seconds into the recording. Drives jump-to-explanation. */
  timestamp: z.number().nonnegative(),
  nearestPage: z.number().int().positive().nullable().default(null),
});

/**
 * An exam hint is grounded or it does not exist.
 *
 * Both evidence fields are required, with no default, so a hint the model
 * cannot attribute fails validation instead of reaching a student. This is the
 * most tempting field in the schema to fabricate and the one most likely to end
 * a student's trust in the product if it is wrong.
 */
export const ExamHint = z.object({
  claim: z.string(),
  evidenceQuote: z.string().min(1),
  timestamp: z.number().nonnegative(),
});

export const LectureNote = z.object({
  title: z.string(),
  lectureNumber: z.number().int().positive().nullable().default(null),
  /** One sentence. What this lecture is actually arguing. */
  oneLine: z.string(),

  /** The path through the lecture, in order. The main read. */
  arc: z.array(Step).default([]),

  concepts: z.array(Concept).default([]),
  formulas: z.array(Formula).default([]),
  figures: z.array(Figure).default([]),
  sections: z.array(Section).default([]),
  examples: z.array(WorkedExample).default([]),
  traps: z.array(Trap).default([]),

  studyGuide: z
    .object({
      mustKnow: z.array(z.string()).default([]),
      likelyTested: z.array(z.string()).default([]),
      prerequisites: z.array(z.string()).default([]),
    })
    .default({ mustKnow: [], likelyTested: [], prerequisites: [] }),

  /** Fused pipeline only. Null means there was no recording. */
  spokenOnly: z.array(Spoken).nullable().default(null),
  emphasis: z.array(Spoken).nullable().default(null),
  examHints: z.array(ExamHint).nullable().default(null),
});

export type LectureNote = z.infer<typeof LectureNote>;
export type Step = z.infer<typeof Step>;
export type Concept = z.infer<typeof Concept>;
export type Formula = z.infer<typeof Formula>;
export type Figure = z.infer<typeof Figure>;
export type Section = z.infer<typeof Section>;
export type WorkedExample = z.infer<typeof WorkedExample>;
export type Trap = z.infer<typeof Trap>;
export type Explained = z.infer<typeof Explained>;

/** Mirrors users.note_prefs. Read at render time, never at generation time. */
export const NotePrefs = z.object({
  /** `plain` shows the friend-voice layer; `qa` renders the quizzable form. */
  voice: z.enum(["plain", "qa"]).default("plain"),
  /** Whether to show the precise statement under each plain explanation. */
  formal: z.boolean().default(false),
  /** `cram` filters to mustKnow. A filter, not a second generation. */
  depth: z.enum(["full", "cram"]).default("full"),
});
export type NotePrefs = z.infer<typeof NotePrefs>;

export const NOTE_STATUSES = ["queued", "writing", "ready", "degraded", "failed"] as const;
export type NoteStatus = (typeof NOTE_STATUSES)[number];

/**
 * Slide pages a note claims to cite that are not in the deck.
 *
 * A citation pointing at a page that does not exist is worse than no citation,
 * because it looks checkable and is not. The generator regenerates once on a
 * non-empty result and stores the note `degraded` if it fails twice.
 */
export function invalidCitations(note: LectureNote, pageCount: number): number[] {
  const cited = new Set<number>();
  const add = (pages: number[]) => pages.forEach((p) => cited.add(p));

  note.arc.forEach((s) => add(s.pages));
  note.concepts.forEach((c) => add(c.pages));
  note.sections.forEach((s) => add(s.pages));
  note.examples.forEach((e) => add(e.pages));
  note.traps.forEach((t) => add(t.pages));
  note.figures.forEach((f) => cited.add(f.page));
  note.formulas.forEach((f) => f.page !== null && cited.add(f.page));

  return [...cited].filter((p) => p > pageCount).sort((a, b) => a - b);
}

/**
 * Roughly how long a note is, for the length ceiling.
 *
 * Output is about 79% of the cost on the text-first path, so length is the
 * single biggest lever on the bill, and a note that pads is worse to read
 * anyway. Counted from the rendered layers rather than from the JSON, because
 * the JSON's keys are not what a student pays for.
 */
export function noteWordCount(note: LectureNote): number {
  const words = (s: string | null) => (s ? s.trim().split(/\s+/).length : 0);
  const explained = (e: Explained) =>
    words(e.plain) + e.points.reduce((n, p) => n + words(p), 0) + words(e.formal) + words(e.analogy);

  return (
    words(note.oneLine) +
    note.arc.reduce(
      (n, s) =>
        n + words(s.heading) + words(s.why) + words(s.lead) + s.points.reduce((m, p) => m + words(p), 0),
      0
    ) +
    note.concepts.reduce((n, c) => n + words(c.name) + explained(c.explain), 0) +
    note.formulas.reduce((n, f) => n + explained(f.explain) + words(f.whenToUse), 0) +
    note.figures.reduce((n, f) => n + words(f.whatItShows) + words(f.whatChangesIt), 0) +
    note.sections.reduce((n, s) => n + words(s.heading) + explained(s.explain), 0) +
    note.examples.reduce((n, e) => n + words(e.setup) + words(e.answer) + words(e.point), 0) +
    note.traps.reduce((n, t) => n + words(t.trap) + words(t.why) + words(t.correction), 0)
  );
}
