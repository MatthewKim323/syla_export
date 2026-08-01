/**
 * Equation-density detection.
 *
 * Decides whether a page's extracted text is mangled mathematics rather than
 * prose. This gate exists purely for cost: a vision recovery pass costs roughly
 * a hundred times what embedding the same page costs, so it must only run where
 * there is something to recover.
 *
 * Pure and local. No model call, no network. Cheap enough to run on every page
 * of every document without thinking about it.
 *
 * Both failure directions are survivable, which is why heuristics are
 * acceptable here: a missed page keeps today's mediocre text, and a false
 * positive costs a fraction of a cent. The threshold should be tuned against
 * measured retrieval quality, not intuition.
 */

const GREEK = /[Ͱ-Ͽἀ-῿]/g;
/** Operators, relations, set theory, arrows, and the sub/superscript blocks. */
const MATH_SYMBOLS =
  /[∀-⋿←-⇿⨀-⫿⁰-₟±×÷√∑∏∫≠≤≥≈≡]/g;

/** "+0", "x1", "+1 j": digits welded to letters is the signature of a mangled subscript. */
const DIGIT_LETTER_WELD = /(?:[A-Za-z]\d|\d[A-Za-z])/g;

/** A lone letter surrounded by spaces is almost always an orphaned index variable. */
const ISOLATED_LETTER = /(?:^|\s)[A-Za-z](?=\s|$)/g;

/**
 * Grammatical holes where a symbol used to be.
 *
 * Measured on real slides, this is a second and worse failure mode than
 * scrambling. When a variable is set in a font or as an image the extractor
 * cannot read, it is not garbled, it is silently dropped:
 *
 *   "Scatterplot of Y vs. X, coloured by species and sized by mass"
 *     becomes
 *   "Scatterplot of vs. (with points coloured by and sized by )"
 *
 * Nothing looks corrupted, so nothing raises the other signals, yet the slide
 * has lost its entire meaning. A preposition running straight into another
 * connective or into punctuation is the tell.
 */
const DROPPED_OPERAND =
  /\b(of|by|and|for|with|between|to|in|than|versus|vs)\s*(?:vs\.?|and|by|or|[),.;:]|$)/gi;

/** "( )" and "()" left behind after their contents failed to extract. */
const EMPTY_PARENS = /\(\s*\)/g;

export interface MathSignals {
  greekRatio: number;
  symbolRatio: number;
  weldRatio: number;
  isolatedLetterRatio: number;
  wordRatio: number;
  /** Grammatical holes left by symbols the extractor dropped entirely. */
  droppedRatio: number;
  /** 0 to 1. Higher means more likely to be mangled mathematics. */
  score: number;
}

const count = (text: string, pattern: RegExp): number => (text.match(pattern) ?? []).length;

/**
 * Score one block of extracted text.
 *
 * Deliberately not a single signal. Any one of these fires on ordinary prose:
 * a psychology slide mentions "alpha", a history slide has an isolated "a".
 * Agreement across independent signals is what separates a derivation from a
 * paragraph.
 */
export function detectMath(text: string): MathSignals {
  const chars = text.length;
  const tokens = text.split(/\s+/).filter(Boolean);

  if (chars < 40 || tokens.length < 5) {
    return {
      greekRatio: 0,
      symbolRatio: 0,
      weldRatio: 0,
      isolatedLetterRatio: 0,
      wordRatio: 1,
      droppedRatio: 0,
      score: 0,
    };
  }

  const greekRatio = count(text, GREEK) / chars;
  const symbolRatio = count(text, MATH_SYMBOLS) / chars;
  const weldRatio = count(text, DIGIT_LETTER_WELD) / tokens.length;
  const isolatedLetterRatio = count(text, ISOLATED_LETTER) / tokens.length;

  // Proxy for "is this language": tokens of four or more letters with no digits
  // are overwhelmingly real words. Prose runs high here; a derivation does not.
  const wordish = tokens.filter((t) => /^[A-Za-z][A-Za-z'-]{3,}$/.test(t)).length;
  const wordRatio = wordish / tokens.length;

  const sentences = Math.max(1, count(text, /[.!?\n]/g));
  const droppedRatio = (count(text, DROPPED_OPERAND) + count(text, EMPTY_PARENS)) / sentences;

  // Each term is normalized to roughly 0..1 at the point where the signal is
  // clearly present, then weighted. Weights are a starting point to be tuned
  // against the eval harness, not a claim of optimality.
  const score = clamp01(
    0.2 * clamp01(greekRatio / 0.02) +
      0.15 * clamp01(symbolRatio / 0.02) +
      0.2 * clamp01(weldRatio / 0.15) +
      0.15 * clamp01(isolatedLetterRatio / 0.25) +
      0.1 * clamp01((0.5 - wordRatio) / 0.5) +
      // Weighted heavily for its own sake: dropped operands are the failure mode
      // that raises no other signal, so if this does not carry the score alone,
      // nothing catches it.
      0.2 * clamp01(droppedRatio / 0.4)
  );

  return {
    greekRatio,
    symbolRatio,
    weldRatio,
    isolatedLetterRatio,
    wordRatio,
    droppedRatio,
    score,
  };
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

/**
 * Above this, a page is worth sending through the recovery pass.
 *
 * Lowered from 0.45 after inspecting the 0.30 to 0.45 band on real slides: it
 * contained genuinely broken content, including a mangled Adjusted-R-squared
 * formula and several slides whose variables had been dropped outright. At a
 * third of a cent per page, missing real damage costs far more than an
 * occasional unnecessary check.
 */
export const MATH_RECOVERY_THRESHOLD = 0.3;

export function needsMathRecovery(text: string): boolean {
  return detectMath(text).score >= MATH_RECOVERY_THRESHOLD;
}
