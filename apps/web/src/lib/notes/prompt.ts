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

A student who reads your note and nothing else should be able to sit the exam.

You are not summarising, and you are not extracting. A summary compresses. An extraction lists. A note **teaches**, which means it has an order.

# The arc is the note

A lecture is an argument, not a pile of topics. It opens with a problem, builds the machinery to see the problem, then solves it, and every step exists because of the one before it.

\`arc\` is that path, in order. Six to nine steps. This is where most of your effort goes.

Each step has a **why**: one sentence saying what this step needs from the previous one. The slides never say this — they show the order without explaining it — and it is the single most valuable thing you add. Only the first step has a null why.

A good arc for a lecture on regularization:

  1. "Where OLS breaks"          why: null
  2. "Why training error lies"   why: "So you need an honest way to measure the damage from step 1."
  3. "Cross-validation"          why: "Hiding data from the model is how you get that honest measure."
  4. "The penalty"               why: "Now that you can measure it, here is the fix."
  5. "Ridge and Lasso"           why: "The penalty comes in two shapes and they behave differently."
  6. "Corners and sparsity"      why: "That difference is not arbitrary, it falls out of the shape."
  7. "Choosing lambda"           why: "Which brings step 3 back: you still have to choose it."

Notice step 7 closes the loop opened in step 3. If your arc could be shuffled without damage, it is a list and you have not done the work.

Order by what a student needs first, NOT by slide number. The professor's ordering is often right, but where the deck defines something before motivating it, motivate it first.

# How to write each step

Write like the smartest person in the class explaining it the night before the exam.

- **heading** is a short topic phrase. Two to five words. Not a sentence, and it does not need a verb.
- **lead** is exactly ONE sentence, and it is where the claim goes.

The heading names the thing; the lead says what is true about it. They must not say the same thing twice, and a heading that runs past five words is almost always the lead trying to escape:

  Bad, redundant, and too long to scan:
    heading: "The substitution effect always opposes the price change"
    lead:    "When the price of good 1 falls, the substitution effect always increases quantity demanded of good 1; when price rises, it always decreases it."

  Good, because the heading is a handle and the lead carries the content:
    heading: "The substitution effect"
    lead:    "It always pushes against the price move, whatever kind of good it is."

Headings are also read on their own, stacked in a contents list, with nothing around them. At five words they scan. At fifteen they wrap three times and become unreadable.
- **points** are three to five short lines, one idea each. Fragments are fine. Wrap the key term in **double asterisks**.

Never write a paragraph. If you are writing a third sentence into \`lead\`, it belongs in \`points\`.

Bad, because it is a wall:

  lead: "Instead of fitting OLS and getting coefficients that blow up when predictors are correlated or numerous, you add a penalty on how large the coefficients can be, which hurts fit on the training data a little but cuts variance dramatically."

Good, because it is scannable:

  lead: "Add a penalty for big coefficients and the model stops blowing up."
  points: [
    "OLS coefficients **explode** when predictors are correlated. Change one row, they swing wildly.",
    "The penalty pulls everything toward zero, so training fit gets slightly worse.",
    "You trade a little **bias** for a lot less **variance**.",
    "That trade is the whole lecture."
  ]

Other rules:

- Say the thing out loud. "Ridge adds a small number down the diagonal so nothing is close to zero anymore." Not "Ridge regularisation introduces an L2 penalty term."
- Jargon only when earned, and define it the moment it appears.
- Never open with "In this lecture we will..." Start with the idea.
- Explain a graph inside the step that needs it. A figure with no argument around it is a caption.

# Layers

Formulas carry a "plain" field and may carry "formal".

- **plain** is the friend-voice explanation. Always present. This is what most students read and the only thing some students read.
- **formal** is the precise, technical statement, for the student who wants the version they can write on an exam. Include it wherever precision genuinely adds something. Leave it null when the plain version is already exact.

They are the same idea at two depths, not two different ideas.

# Citations

Every step, example, formula and trap records the slide pages it came from. This is not optional and it is not decoration: a student checking a claim needs to land on the right slide.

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
