/**
 * Reconstructing mathematics from PDF glyph positions.
 *
 * A PDF has no notion of an exponent. It has glyphs at coordinates, and the
 * only thing that makes K^(1/4) an exponent rather than the three characters
 * "K14" is that the 1 and 4 are smaller and sit higher. Every text extractor
 * that reads only the string layer destroys this, which is why the Cobb-Douglas
 * production function in a real lecture came out as:
 *
 *   Y= K Τ1 4L Τ1 2
 *
 * when it should be Y = K^(1/4) L^(1/2). A student asking about that formula
 * got confident nonsense, which is worse than no answer.
 *
 * Three structures carry almost all of the damage, and all three are visible in
 * the geometry:
 *
 *   superscript   smaller glyph, baseline raised     ->  ^(...)
 *   subscript     smaller glyph, baseline lowered    ->  _...
 *   stacked       same size, one above and one below ->  (num/den)
 *
 * Cambria Math also emits U+03A4 (Greek capital Tau) as its linear fraction
 * marker, so a superscript reading "Τ1 4" is the fraction one quarter.
 *
 * The governing rule throughout: when the geometry is ambiguous, emit the plain
 * text unchanged. A wrong formula inserted into someone's revision notes is
 * worse than an unreconstructed one, because the unreconstructed one looks
 * broken and the wrong one looks authoritative.
 */

export interface GlyphItem {
  str: string;
  /** Baseline x, from the text matrix. */
  x: number;
  /** Baseline y. Higher is further up the page. */
  y: number;
  /** Rendered font size. */
  size: number;
  /** Rendered width of this run, used to tell a word gap from a kerning gap. */
  width?: number;
  font?: string;
}

/** Cambria Math's linear fraction marker, mis-mapped to Greek capital Tau. */
const FRACTION_MARKER = "Τ";

/** A glyph must be this much smaller than the line to count as a script. */
const SCRIPT_SIZE_RATIO = 0.92;

/** And its baseline must move by this fraction of the line's size. */
const SCRIPT_OFFSET_RATIO = 0.18;

/**
 * Two glyphs closer together than this, relative to size, are one glyph drawn
 * twice.
 *
 * PDF producers fake bold by stamping the same character two or three times a
 * fraction of a point apart. Read as text that becomes "ppartial" and "xx1",
 * seen on real economics slides as the partial-derivative symbol doubling
 * across every second-order condition. A real repeated letter sits a full
 * advance width away, so the gap separates them cleanly.
 */
const OVERSTRIKE_RATIO = 0.16;

/** Items within this fraction of a size are on the same line. */
const LINE_TOLERANCE = 0.95;

/**
 * A horizontal gap this wide, relative to the font size, is a space.
 *
 * PDFs do not have to write spaces. Most emit each word as its own positioned
 * run and let the coordinates do the spacing, so concatenating the runs gives
 * "leastsquaresusingmatrices". Measured on a real textbook, 18% of chunks came
 * out that way before this existed.
 *
 * 0.17em is below a typeset space (0.25 to 0.33em) and above the kerning
 * between letters of one word, which is what the threshold has to separate.
 */
const SPACE_GAP_RATIO = 0.17;

const isNumeric = (s: string) => /^[−\-+]?[\d.]+$/.test(s.trim());

/**
 * The size the line is actually set in.
 *
 * Taken as the largest size present, not the most common one. On a dense
 * formula the scripts outnumber the base text: "Y = K^(1/4) L^(1/2)" is five
 * base characters against eight in the exponents, so choosing by frequency
 * picks the exponent size and then classifies the formula itself as a
 * subscript. Scripts are smaller than their base by definition, so the maximum
 * is the reliable signal and frequency is not.
 *
 * One exception: a lone oversized glyph is a stretched delimiter, a big
 * integral sign or a tall bracket spanning a fraction. Those are set far larger
 * than the text they enclose and would drag the base size up, so a size held by
 * a single item and more than half again the next size down is ignored.
 */
function dominantSize(items: GlyphItem[]): number {
  const counts = new Map<number, number>();
  for (const it of items) {
    const key = Math.round(it.size * 2) / 2;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const sizes = [...counts.keys()].sort((a, b) => b - a);
  for (const [i, size] of sizes.entries()) {
    const next = sizes[i + 1];
    const isLoneDelimiter = counts.get(size) === 1 && next !== undefined && size > next * 1.5;
    if (!isLoneDelimiter) return size;
  }
  return sizes[0] ?? 0;
}

/** The baseline most of the line sits on, by the same argument. */
function dominantBaseline(items: GlyphItem[], size: number): number {
  const onSize = items.filter((i) => i.size >= size * SCRIPT_SIZE_RATIO);
  if (!onSize.length) return items[0]?.y ?? 0;
  const ys = onSize.map((i) => i.y).sort((a, b) => a - b);
  // onSize is non-empty by the guard above, so the median index is in range.
  return ys[Math.floor(ys.length / 2)]!;
}

type Role = "base" | "super" | "sub";

function roleOf(item: GlyphItem, size: number, baseline: number): Role {
  const smaller = item.size < size * SCRIPT_SIZE_RATIO;
  const offset = item.y - baseline;
  const threshold = size * SCRIPT_OFFSET_RATIO;

  if (smaller && offset > threshold) return "super";
  if (smaller && offset < -threshold) return "sub";

  // A full-size glyph has to move much further before it counts as a script.
  // Combining marks are set at full size and lifted slightly: the overbar on
  // K-bar sits 5.8pt above a 30pt line, just past the script threshold, and
  // reading it as an exponent tears "K-bar" into a letter and a superscript.
  // Only a fraction's numerator moves a full-size glyph that far.
  const stackedThreshold = size * 0.35;
  if (!smaller && offset > stackedThreshold) return "super";
  if (!smaller && offset < -stackedThreshold) return "sub";
  return "base";
}

/**
 * Turn a superscript run into text.
 *
 * "Τ1 4" is the linear fraction one quarter. "−1 2" likewise, carrying its sign.
 * Anything else is emitted as-is, because guessing at an unfamiliar shape is
 * how a wrong formula gets written.
 */
/**
 * Two numeric tokens and nothing else, which is what a fraction looks like once
 * its bar is gone. Returns the linear form, or null when the run is something
 * we should not guess at.
 */
function asFraction(parts: string[]): string | null {
  const [num, den] = parts;
  if (parts.length !== 2 || !num || !den) return null;
  return isNumeric(num) && isNumeric(den) ? `${num}/${den}` : null;
}

function renderSuperscript(text: string): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";

  if (cleaned.includes(FRACTION_MARKER)) {
    // The marker is emitted before or after its operands depending on the
    // order the glyphs were laid down, so its position carries no meaning.
    const rest = cleaned.split(FRACTION_MARKER).join(" ").replace(/\s+/g, " ").trim();
    const marked = asFraction(rest.split(/\s+/));
    if (marked) return `^(${marked})`;
    return rest ? `^(${rest})` : "";
  }

  // A bare "1 2" inside a superscript is a fraction whose marker was dropped.
  const bare = asFraction(cleaned.split(/\s+/));
  if (bare) return `^(${bare})`;

  return cleaned.length === 1 ? `^${cleaned}` : `^(${cleaned})`;
}

function renderSubscript(text: string): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  return cleaned.length === 1 ? `_${cleaned}` : `_(${cleaned})`;
}

/**
 * Detect a stacked fraction: one glyph above the baseline and one below, in the
 * same column.
 *
 * This is genuinely ambiguous with a base carrying both a subscript and a
 * superscript. Both put one glyph above and one below at the same x, and the
 * text layer records nothing else: the fraction bar is drawn, not written.
 *
 * Symmetry separates them. A fraction is centred on its bar, so numerator and
 * denominator sit at nearly equal distances from the line. Scripts hang off a
 * base, and typography places a superscript far higher than a subscript hangs
 * low, roughly 0.45em against 0.2em. Measured on the real slide, the fraction
 * one half sits at +17.5 and -15.2 around a 30pt line: large and symmetric.
 *
 * When the offsets are not symmetric, it is left as scripts. Erring that way
 * means an occasional x^(2/i) is written x_i^2, which is ugly but true, rather
 * than turning a real subscript into a fraction, which is false.
 */
function extractStackedFractions(
  items: (GlyphItem & { role: Role })[],
  size: number,
  baseline: number
): Map<number, string> {
  const replacements = new Map<number, string>();
  const used = new Set<number>();

  const MIN_OFFSET = size * 0.35;
  const MAX_ASYMMETRY = 1.35;

  for (let i = 0; i < items.length; i++) {
    const above = items[i];
    if (!above || used.has(i) || above.role !== "super") continue;
    const up = above.y - baseline;
    if (up < MIN_OFFSET) continue;

    for (let j = i + 1; j < items.length; j++) {
      const below = items[j];
      if (!below || used.has(j) || below.role !== "sub") continue;
      // Same column, within half a character width.
      if (Math.abs(below.x - above.x) > size * 0.5) continue;

      const down = baseline - below.y;
      if (down < MIN_OFFSET) continue;
      const asymmetry = Math.max(up, down) / Math.min(up, down);
      if (asymmetry > MAX_ASYMMETRY) continue;

      const num = above.str.trim();
      const den = below.str.trim();
      if (!num || !den) continue;

      replacements.set(i, `(${num}/${den})`);
      used.add(i);
      used.add(j);
      replacements.set(j, "");
      break;
    }
  }

  return replacements;
}

/**
 * Rebuild one visual line of text with its mathematics intact.
 *
 * Items must already be grouped into a line and ordered left to right.
 */
/**
 * Drop glyphs stamped on top of the one before them.
 *
 * Compared on the rendered string and the baseline, so a genuine "ll" in
 * "hello" survives: those sit an advance width apart, while an overstrike sits
 * a rounding error apart.
 */
/**
 * Collapse a glyph stamped twice inside one run.
 *
 * pdf.js sometimes merges an overstrike into a single text item, so it arrives
 * as the string "pp" rather than two items to compare. Deduping across items
 * cannot see that, which left 94 of 1000 chunks still reading as "ppartial".
 *
 * Restricted to mathematical alphanumerics and the partial-derivative sign,
 * where a doubled character is always an artifact: real notation writes p
 * squared as a superscript, never as pp. Ordinary text is untouched, so "hello"
 * and "assess" survive.
 */
function collapseDoubledMath(text: string): string {
  return text.replace(
    /([\u{1D400}-\u{1D7FF}\u{2202}])\1+/gu,
    (_m, ch: string) => ch
  );
}

function dropOverstrikes(items: GlyphItem[], size: number): GlyphItem[] {
  const out: GlyphItem[] = [];
  for (const item of items) {
    const prev = out[out.length - 1];
    if (
      prev &&
      prev.str === item.str &&
      item.str.trim() &&
      Math.abs(item.x - prev.x) < size * OVERSTRIKE_RATIO &&
      Math.abs(item.y - prev.y) < size * OVERSTRIKE_RATIO
    ) {
      continue;
    }
    out.push(item);
  }
  return out;
}

export function reconstructLine(items: GlyphItem[]): string {
  // Whitespace-only items are kept, because the gaps between words are real,
  // but a line made entirely of them carries nothing.
  const present = items
    .filter((i) => i.str.length)
    .map((i) => ({ ...i, str: collapseDoubledMath(i.str) }));
  if (!present.some((i) => i.str.trim())) return "";

  const size = dominantSize(present);
  if (!size) return present.map((i) => i.str).join("");

  const baseline = dominantBaseline(present, size);
  const deduped = dropOverstrikes(present, size);
  const roled = deduped.map((i) => ({ ...i, role: roleOf(i, size, baseline) }));
  const stacked = extractStackedFractions(roled, size, baseline);

  let out = "";
  let pendingScript: { role: Role; text: string } | null = null;
  // Where the previous glyph physically ended, whatever its role. Measuring
  // from the last *base* item instead would ignore the width of an exponent
  // and report a large gap immediately after every superscript, inserting a
  // space in the middle of a term.
  let lastEndX: number | null = null;

  /**
   * Whether a visible gap separates this item from the previous one.
   *
   * Only a base item can open a word: a script is positioned away from its
   * base by design, and treating that offset as a space would put one inside
   * every exponent.
   */
  const needsSpace = (item: GlyphItem & { role: Role }): boolean => {
    if (lastEndX === null || item.role !== "base") return false;
    if (!out || /\s$/.test(out) || /^\s/.test(item.str)) return false;
    return item.x - lastEndX > size * SPACE_GAP_RATIO;
  };

  const flush = () => {
    if (!pendingScript) return;
    out +=
      pendingScript.role === "super"
        ? renderSuperscript(pendingScript.text)
        : renderSubscript(pendingScript.text);
    pendingScript = null;
  };

  // Indexed because the stacked-fraction map is keyed on position, and entries()
  // rather than a counting loop so the item is known to exist.
  for (const [i, item] of roled.entries()) {
    if (stacked.has(i)) {
      flush();
      out += stacked.get(i)!;
      lastEndX = item.x + (item.width ?? 0);
      continue;
    }

    if (item.role === "base") {
      flush();
      if (needsSpace(item)) out += " ";
      out += item.str;
      lastEndX = item.x + (item.width ?? 0);
      continue;
    }

    // Scripts occupy width too, so the next base measures its gap from here.
    lastEndX = item.x + (item.width ?? 0);

    // Consecutive script glyphs of the same role belong to one expression.
    if (pendingScript && pendingScript.role === item.role) {
      pendingScript.text += item.str;
    } else {
      flush();
      pendingScript = { role: item.role, text: item.str };
    }
  }
  flush();

  return out;
}

/**
 * Group glyphs into visual lines and rebuild each.
 *
 * Scripts sit off the baseline by design, so lines are formed around the
 * dominant text size of the page: grouping on exact baselines would put every
 * exponent on a line of its own and lose the association entirely.
 */
export function reconstructPage(items: GlyphItem[]): string {
  const present = items.filter((i) => i.str.trim().length);
  if (!present.length) return "";

  const pageSize = dominantSize(present) || 12;
  const tolerance = pageSize * LINE_TOLERANCE;

  const sorted = [...present].sort((a, b) => b.y - a.y || a.x - b.x);

  const lines: GlyphItem[][] = [];
  for (const item of sorted) {
    const line = lines[lines.length - 1];
    // Compared against the line's largest baseline, so a raised exponent joins
    // the line it belongs to rather than starting a new one.
    if (line && Math.abs(Math.max(...line.map((l) => l.y)) - item.y) <= tolerance) {
      line.push(item);
    } else {
      lines.push([item]);
    }
  }

  return lines
    .map((line) => reconstructLine([...line].sort((a, b) => a.x - b.x)))
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}
