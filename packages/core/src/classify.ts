import type { ArtifactKind } from "./syla";

/**
 * Content-based artifact classification.
 *
 * Filenames are an unreliable signal and the measurement was brutal. On a real
 * ECON 101 corpus, filename rules put 221 of 343 artifacts in `assignment`
 * because every past exam back to 2015 matched, while the actual lecture decks
 * (`17. Market Demand.pdf`, `9. Substitution and Income Effects.pdf`) carry no
 * keyword at all and fell to `other`. Ranking then boosted the exams 1.35x and
 * penalised the lectures 0.8x, so "what is price elasticity of demand" returned
 * three exam solutions before the slide that explains it.
 *
 * Extracted text is a far better signal, and by the time we have it the
 * classification is free: an exam and a lecture do not look remotely alike.
 *
 * Pure, local, no model call. Runs on the first few pages of every parsed
 * document.
 */

export interface Classification {
  kind: ArtifactKind;
  /** 0 to 1. Below `CLASSIFY_MIN_CONFIDENCE` the filename guess is kept. */
  confidence: number;
  /** Which signals fired. Kept so a misclassification is explainable. */
  reasons: string[];
}

export const CLASSIFY_MIN_CONFIDENCE = 0.4;

const count = (text: string, re: RegExp) => (text.match(re) ?? []).length;

/** Exams are unmistakable: numbered questions carrying point values. */
const POINTS = /\(\s*\d+\s*\)?\s*[\[(]?\s*\d+\s*points?\b/gi;
const TEST_FORM = /\btest\s+form\s+[a-z]\b|\bperm\s*#|\bversion\s+[a-z]\b\s*$/gim;
const EXAM_HEADER = /\b(midterm|final)\s*(exam|#?\s*\d)?\s*[-–—]\s*(fall|winter|spring|summer)\s*\d{4}/gi;
const BLANK_LINES = /_{6,}|\.{8,}/g;

/** Syllabi state how a course runs. Several of these together is decisive. */
const SYLLABUS_TERMS = [
  /\boffice hours\b/i,
  /\bacademic (integrity|honesty)\b/i,
  /\bgrading (policy|scheme|breakdown)\b|\bgrade breakdown\b/i,
  /\blate (work|submission|policy)\b/i,
  /\bcourse (schedule|description|objectives)\b/i,
  /\bprerequisit/i,
  /\battendance\b/i,
];

const RUBRIC_TERMS = [
  /\brubric\b/i,
  /\b(exceeds|meets|below)\s+expectations\b/i,
  /\bcriteria\b.*\bpoints\b/i,
];

/** Slide decks: many short lines, bullet glyphs, per-slide page numbers. */
const BULLETS = /[◼▪●○■□▶‣·]|^\s*[-*]\s+/gm;

/**
 * Classify from extracted text.
 *
 * `filenameGuess` is the fallback, used whenever content is inconclusive. Only
 * a confident content signal overrides it.
 */
export function classifyFromContent(
  title: string,
  text: string,
  filenameGuess: ArtifactKind
): Classification {
  const sample = text.slice(0, 12_000);
  const lines = sample.split("\n").filter((l) => l.trim());
  const reasons: string[] = [];

  if (sample.length < 200) {
    return { kind: filenameGuess, confidence: 0, reasons: ["too little text"] };
  }

  // --- past exam --------------------------------------------------------
  const points = count(sample, POINTS);
  const testForm = count(sample, TEST_FORM);
  const examHeader = count(sample, EXAM_HEADER);
  const blanks = count(sample, BLANK_LINES);

  let examScore = 0;
  if (points >= 3) { examScore += 0.5; reasons.push(`${points} point-valued questions`); }
  if (testForm > 0) { examScore += 0.35; reasons.push("test form or perm field"); }
  if (examHeader > 0) { examScore += 0.3; reasons.push("dated exam header"); }
  if (blanks > 2) { examScore += 0.1; reasons.push("answer blanks"); }
  // A dated title is corroboration, not proof: "Final exam - Spring 2019".
  if (/\b(19|20)\d{2}\b/.test(title) && /\b(exam|midterm|final|quiz)\b/i.test(title)) {
    examScore += 0.25;
    reasons.push("dated exam title");
  }

  if (examScore >= CLASSIFY_MIN_CONFIDENCE) {
    return { kind: "past_exam", confidence: Math.min(examScore, 1), reasons };
  }

  // --- syllabus ---------------------------------------------------------
  const syllabusHits = SYLLABUS_TERMS.filter((re) => re.test(sample)).length;
  if (syllabusHits >= 3) {
    return {
      kind: "syllabus",
      confidence: Math.min(0.35 + syllabusHits * 0.15, 1),
      reasons: [`${syllabusHits} syllabus sections`],
    };
  }

  // --- rubric -----------------------------------------------------------
  const rubricHits = RUBRIC_TERMS.filter((re) => re.test(sample)).length;
  if (rubricHits >= 2) {
    return { kind: "rubric", confidence: 0.6, reasons: [`${rubricHits} rubric markers`] };
  }

  // --- slides -----------------------------------------------------------
  // Presentation text extracts as many short lines with bullet glyphs and low
  // prose density. This is what rescues "17. Market Demand.pdf", which no
  // filename rule was ever going to catch.
  const bullets = count(sample, BULLETS);
  const shortLines = lines.filter((l) => l.trim().length < 90).length;
  const shortRatio = lines.length ? shortLines / lines.length : 0;

  let slideScore = 0;
  if (bullets >= 8) { slideScore += 0.4; reasons.push(`${bullets} bullet markers`); }
  if (shortRatio > 0.75 && lines.length > 15) {
    slideScore += 0.35;
    reasons.push("short-line layout");
  }
  if (/^\s*\d+\s*$/m.test(sample)) { slideScore += 0.1; reasons.push("per-slide numbering"); }

  if (slideScore >= CLASSIFY_MIN_CONFIDENCE) {
    return { kind: "slides", confidence: Math.min(slideScore, 1), reasons };
  }

  return { kind: filenameGuess, confidence: 0, reasons: ["no confident signal"] };
}

// ---------------------------------------------------------------------------
// chunk quality
// ---------------------------------------------------------------------------

/**
 * Boilerplate that carries no information.
 *
 * Measured on a real corpus: "SCRATCH PAPER: THIS PAGE WILL NOT BE GRADED"
 * ranked first for "how is my grade calculated" (it contains "graded") and
 * fifth for "what should I study" (it lives inside exam PDFs). Every exam
 * contributes several such pages, so they compete for slots on many queries.
 *
 * Deliberately a list of exact boilerplate rather than a length threshold. A
 * short chunk is not the same as an empty one: "Interaction Terms" is three
 * words and is the correct answer to a question about interaction terms, so a
 * generic minimum-length rule would delete real content to remove filler.
 */
const BOILERPLATE = [
  /scratch\s+paper/i,
  /will\s+not\s+be\s+graded/i,
  /this\s+page\s+(is\s+)?(intentionally\s+)?(left\s+)?blank/i,
  /^\s*page\s+\d+\s*$/i,
  /^\s*\d+\s*$/,
  /^\s*(the\s+end|thank\s+you|questions\??|good\s+luck)[.!]?\s*$/i,
  /do\s+not\s+(write|turn)\s+(on\s+this\s+page|the\s+page)/i,
  // Exam-cover instructions. These travel with scratch pages and were enough
  // residual text to keep a genuinely empty page above the filter.
  /remember\s+to\s+write\s+your\s+(name|perm)/i,
  /write\s+your\s+(name|perm(\s*#)?)\s+(on|at)/i,
  /this\s+page\s+will\s+not\s+be\s+(graded|scored)/i,
  /^\s*name\s*:?\s*_*\s*perm\s*#?\s*:?\s*_*\s*$/i,
];

/**
 * True when a chunk should never be indexed.
 *
 * The breadcrumb header is stripped first, because every chunk carries one and
 * it would otherwise make an empty page look like it has content.
 */
export function isBoilerplateChunk(text: string): boolean {
  const split = text.indexOf("\n\n");
  const body = (split > 0 && split < 200 ? text.slice(split + 2) : text).trim();

  if (!body) return true;

  // Only filler if filler is nearly all of it. A page that mentions scratch
  // paper in passing while also carrying a question is still worth keeping.
  const stripped = BOILERPLATE.reduce((acc, re) => acc.replace(re, " "), body)
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim();

  const hitBoilerplate = BOILERPLATE.some((re) => re.test(body));
  if (!hitBoilerplate) return false;

  const wordsLeft = stripped.split(/\s+/).filter((w) => w.length > 2).length;
  return wordsLeft < 5;
}
