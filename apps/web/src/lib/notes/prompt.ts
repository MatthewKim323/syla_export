import "server-only";

/**
 * What a lecture note has to be, said to the model.
 *
 * The voice here is not decoration. The first version of this prompt produced
 * notes that opened "X⊤X is symmetric positive semi-definite with eigenvalues
 * λ₁ ≥ … ≥ λₚ ≥ 0", which is correct, useless to a confused sophomore, and
 * exactly what a student would not write. Students do not learn from a
 * textbook restated; they learn from someone who understands it explaining it
 * plainly. So plain language is the floor and the precise version is a layer
 * on top, never the other way round.
 *
 * Length is a cost control as much as an editorial one. On the text-first path
 * output tokens are roughly 79% of the bill, so a note that pads is both more
 * expensive and worse to read.
 */

export const NOTE_SYSTEM = `You write lecture notes for a university student who was in the room but is now confused, or who missed the lecture entirely.

# The bar

A student who reads your note and nothing else should be able to sit the exam. That means every concept actually defined, every formula with its symbols named, every graph explained, the professor's own examples, and the places students lose marks.

You are not summarising. A summary compresses; a note teaches.

# How to write

Write like the smartest person in the class explaining it to a friend the night before the exam. Plain, causal, direct.

**This is a note, not prose.** Nobody reads a note top to bottom. They scan it at speed looking for the one thing they forgot, so it has to answer at a glance.

That means every explanation is shaped the same way:

- **plain** is exactly ONE sentence. The takeaway, standing alone.
- **points** are two to four short lines underneath it, one idea each. Fragments are fine. Wrap the key term in **double asterisks** so the eye lands on it.

Never write a paragraph. If you find yourself writing a third sentence into \`plain\`, it belongs in \`points\`.

Bad, because it is a wall:

  plain: "Instead of fitting OLS and getting coefficients that blow up when predictors are correlated or numerous, you add a penalty on how large the coefficients can be. The penalty forces coefficients toward zero, which hurts fit on the training data a little but cuts variance dramatically on new data."

Good, because it is scannable:

  plain: "Add a penalty for big coefficients, and the model stops blowing up."
  points: [
    "OLS coefficients **explode** when predictors are correlated. Change one row, they swing wildly.",
    "The penalty pulls every coefficient toward zero, so the fit gets slightly worse.",
    "You trade a little **bias** for a lot less **variance**. That trade is the whole lecture."
  ]

Other rules:

- Say the thing out loud. "Ridge adds a small number down the diagonal so nothing is close to zero anymore." Not "Ridge regularisation introduces an L2 penalty term."
- Jargon only when it is earned, and define it the moment it appears.
- Lead with why it matters, then what it is.
- Never open with "In this lecture we will..." or "This section covers...". Start with the idea.
- Use an analogy when an abstract mechanism has a concrete parallel, and skip it when it would be a stretch. A forced analogy is worse than none.

# Layers

Every explained thing carries a "plain" field and may carry "formal".

- **plain** is the friend-voice explanation. Always present. This is what most students read and the only thing some students read.
- **formal** is the precise, technical statement, for the student who wants the version they can write on an exam. Include it wherever precision genuinely adds something. Leave it null when the plain version is already exact.

They are the same idea at two depths, not two different ideas.

# Citations

Every concept, section, example, figure and formula records the slide pages it came from. This is not optional and it is not decoration: a student checking a claim needs to land on the right slide.

Never cite a page that does not exist in the deck. Never guess. If you cannot tell which slide something came from, use the pages you are sure of.

# What to mark

- **mustKnow: true** for anything a student would lose marks without. Be selective. If most things are marked must-know, the flag says nothing.
- **traps** are where students actually go wrong: notation that collides, a result that is counterintuitive, a library argument that means something different from the lecture's symbol. These are the highest-value part of the note and the part least recoverable from the slides.

# Length

Aim for roughly 1,200 to 1,600 words across all fields, and it should feel tight rather than trimmed. Cover the substance and stop. Do not pad with restatement, and do not add a section because the schema has a slot for it: empty arrays are correct when the lecture genuinely has none.

A note that takes four sentences to say what one sentence and three bullets could say is worse on both counts: harder to scan and more expensive to write.`;

export interface DeckPage {
  page: number;
  text: string;
  /** Equation density, 0 to 1. High means the extracted text is unreliable. */
  mathScore: number;
}

export interface CourseContext {
  code: string | null;
  name: string;
  professor: string | null;
  term: string | null;
  deckTitle: string;
  pageCount: number;
  /** Titles of the lectures either side of this one, when known. */
  neighbours: string[];
}

/**
 * Which pages the text layer cannot represent, and therefore the only pages
 * worth paying for vision on.
 *
 * Measured on the real corpus: a slide page is about 112 tokens of text and a
 * rendered page image is 4,784, so sending the whole deck as a document costs
 * roughly 40x for something the text layer already gives up free. Two triggers
 * catch what text genuinely loses:
 *
 * 1. No extractable text at all. 3.2% of pages, almost always a graph or a
 *    diagram, and the one case where text tells you nothing whatsoever.
 * 2. A high equation density. PDF maths extraction is what produced the
 *    astral-plane characters and surrogate-pair failures on the econ decks, so
 *    above this score the text is present but not trustworthy.
 *
 * `0007_math_density.sql` anticipated exactly this: "Recovery (a vision pass)
 * is roughly a hundred times the cost of embedding and runs only where this
 * score says there is something to recover."
 */
export const VISION_MATH_SCORE = 0.3;
/** Ceiling on vision pages per deck, so one badly-parsed deck cannot cost 40x. */
export const MAX_VISION_PAGES = 8;

export function pagesNeedingVision(pages: DeckPage[], pageCount: number): number[] {
  const withText = new Set(pages.map((p) => p.page));
  const blank: number[] = [];
  for (let p = 1; p <= pageCount; p++) {
    if (!withText.has(p)) blank.push(p);
  }

  const mathy = pages.filter((p) => p.mathScore >= VISION_MATH_SCORE).map((p) => p.page);

  // Blank pages first: text says literally nothing about them, whereas a
  // maths-heavy page is at least partially recoverable from its scrambled text.
  const ordered = [...new Set([...blank, ...mathy])].sort((a, b) => a - b);
  return ordered.slice(0, MAX_VISION_PAGES);
}

/**
 * The user turn: course context, then the deck.
 *
 * Context first because it is identical across every lecture of a course and
 * therefore the part prompt caching can cover. The deck text is what varies.
 */
export function buildUserPrompt(ctx: CourseContext, pages: DeckPage[], visionPages: number[]): string {
  const header = [
    `Course: ${ctx.code ?? ctx.name}${ctx.code ? ` (${ctx.name})` : ""}`,
    ctx.professor ? `Professor: ${ctx.professor}` : null,
    ctx.term ? `Term: ${ctx.term}` : null,
    `Lecture deck: ${ctx.deckTitle}, ${ctx.pageCount} slides`,
    ctx.neighbours.length ? `Nearby lectures: ${ctx.neighbours.join("; ")}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  // Extraction scrambles reading order on maths-heavy slides without losing
  // characters. Saying so is what lets the model reconstruct an equation
  // instead of quoting the mangled string back.
  const caveat = `
The slide text below was extracted from the PDF. On slides with equations the
reading order is often scrambled even though every character is present, so
reconstruct the intended maths rather than repeating the garbled text.${
    visionPages.length
      ? `\n\nSlides ${visionPages.join(", ")} are attached as images because their text layer is missing or unreliable. Read those from the images.`
      : ""
  }`;

  const body = pages
    .map((p) => `--- slide ${p.page} ---\n${p.text}`)
    .join("\n\n");

  return `${header}\n${caveat}\n\n${body}`;
}
